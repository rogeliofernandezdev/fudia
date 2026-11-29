package sunat

import (
	"context"
	"encoding/base64"
	"errors"
	"io"
	"net/http"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"

	"github.com/beevik/etree"
	"github.com/foods-platform/foods-backend/internal/modules/einvoicing/domain"
	"github.com/foods-platform/foods-backend/internal/modules/einvoicing/ports"
)

const fault1033 = `<soap-env:Envelope xmlns:soap-env="http://schemas.xmlsoap.org/soap/envelope/"><soap-env:Body><soap-env:Fault><faultcode>soap-env:Client.1033</faultcode><faultstring>El comprobante fue registrado previamente con otros datos</faultstring></soap-env:Fault></soap-env:Body></soap-env:Envelope>`

// cdrFor is a CDR that names the document and buyer it answers, as SUNAT does.
func cdrFor(t *testing.T, code, documentID, recipient string, notes ...string) []byte {
	t.Helper()
	var noteXML string
	for _, n := range notes {
		noteXML += `<cbc:Note>` + n + `</cbc:Note>`
	}
	content := `<?xml version="1.0"?><ar:ApplicationResponse xmlns:ar="urn:oasis:names:specification:ubl:schema:xsd:ApplicationResponse-2" xmlns:cac="urn:oasis:names:specification:ubl:schema:xsd:CommonAggregateComponents-2" xmlns:cbc="urn:oasis:names:specification:ubl:schema:xsd:CommonBasicComponents-2">` +
		`<cbc:ID>171234567890</cbc:ID>` + noteXML + `<cac:DocumentResponse><cac:Response><cbc:ReferenceID>` + documentID + `</cbc:ReferenceID><cbc:ResponseCode>` + code + `</cbc:ResponseCode><cbc:Description>La Factura numero ` + documentID + `, ha sido aceptada</cbc:Description></cac:Response>` +
		`<cac:DocumentReference><cbc:ID>` + documentID + `</cbc:ID></cac:DocumentReference>` +
		`<cac:RecipientParty><cac:PartyIdentification><cbc:ID schemeID="6">` + recipient + `</cbc:ID></cac:PartyIdentification></cac:RecipientParty></cac:DocumentResponse></ar:ApplicationResponse>`
	zipped, err := zipFile("R-test.xml", []byte(content))
	if err != nil {
		t.Fatal(err)
	}
	return zipped
}

func statusCdrResponse(code, message string, content []byte) string {
	inner := `<statusCode>` + code + `</statusCode><statusMessage>` + message + `</statusMessage>`
	if content != nil {
		inner = `<content>` + base64.StdEncoding.EncodeToString(content) + `</content>` + inner
	}
	return `<S:Envelope xmlns:S="http://schemas.xmlsoap.org/soap/envelope/"><S:Body><ns2:getStatusCdrResponse xmlns:ns2="http://service.sunat.gob.pe"><statusCdr>` + inner + `</statusCdr></ns2:getStatusCdrResponse></S:Body></S:Envelope>`
}

func invoiceDocument(t *testing.T) ports.Document {
	general := []domain.TaxComponent{{Code: "general", Name: "IGV", Rate: "0.180000"}}
	return sampleDocument(t, "01", "F001", 21, domain.Customer{DocumentType: "RUC", DocumentNumber: "20100047218", Name: "Cliente S.A.C."}, "6", general)
}

// A first send that times out after SUNAT accepted it: the retry gets 1033,
// the provider consults getStatusCdr and keeps the real CDR (never REJECTED,
// same signature, same number).
func TestTimeoutThen1033RecoversAcceptedCDR(t *testing.T) {
	d := invoiceDocument(t)
	var mu sync.Mutex
	sends := 0
	var consulted map[string]string
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		body, _ := io.ReadAll(r.Body)
		doc := etree.NewDocument()
		_ = doc.ReadFromBytes(body)
		switch r.Header.Get("SOAPAction") {
		case "urn:sendBill":
			mu.Lock()
			sends++
			first := sends == 1
			mu.Unlock()
			if first {
				// SUNAT registers the document but its answer never arrives.
				select {
				case <-release:
				case <-r.Context().Done():
				}
				return
			}
			w.WriteHeader(500)
			_, _ = io.WriteString(w, fault1033)
		case "urn:getStatusCdr":
			mu.Lock()
			consulted = map[string]string{}
			for _, tag := range []string{"Username", "Password", "rucComprobante", "tipoComprobante", "serieComprobante", "numeroComprobante"} {
				if el := doc.FindElement("//" + tag); el != nil {
					consulted[tag] = el.Text()
				}
			}
			mu.Unlock()
			_, _ = io.WriteString(w, statusCdrResponse("0004", "La constancia existe", cdrFor(t, "0", "F001-21", "20100047218")))
		default:
			t.Errorf("unexpected SOAPAction %q", r.Header.Get("SOAPAction"))
		}
	}))
	t.Cleanup(server.Close)
	t.Cleanup(func() { close(release) }) // runs first: unblocks the lost answer
	p := New().WithEndpoints(server.URL, server.URL).WithConsultEndpoints(server.URL, server.URL).WithClient(&http.Client{Timeout: 300 * time.Millisecond})

	first, err := p.Issue(context.Background(), d)
	var unconfirmed *ports.UnconfirmedError
	if err == nil || errors.As(err, &unconfirmed) || first.Status != "" || first.DigestValue == "" {
		t.Fatalf("a timeout is a plain retryable error: %+v %v", first, err)
	}
	second, err := p.Issue(context.Background(), d)
	if err != nil || second.Status != domain.StatusAccepted || second.Code != "0" || !strings.Contains(second.Message, "recuperada") {
		t.Fatalf("1033 must recover the accepted CDR: %+v %v", second, err)
	}
	if second.DigestValue != first.DigestValue || len(second.Files) != 2 || second.Files[1].Kind != "cdr" || second.Reference != "20000000001-01-F001-21" {
		t.Fatalf("same signature with signed XML and CDR: %+v", second)
	}
	want := map[string]string{"Username": "20000000001MODDATOS", "Password": "MODDATOS", "rucComprobante": "20000000001", "tipoComprobante": "01", "serieComprobante": "F001", "numeroComprobante": "21"}
	for key, value := range want {
		if consulted[key] != value {
			t.Fatalf("getStatusCdr %s=%q, want %q", key, consulted[key], value)
		}
	}
}

// When the CDR cannot be read the document stays retryable (ERROR), never
// REJECTED; the real outcome of the CDR is kept when it can.
func TestAlreadyRegisteredWithoutCDRIsRetryable(t *testing.T) {
	d := invoiceDocument(t)
	consult := func(body string) *httptest.Server {
		return soapServer(t, 200, func(r *http.Request) string {
			if r.Header.Get("SOAPAction") == "urn:sendBill" {
				return fault1033
			}
			return body
		})
	}
	closed := httptest.NewServer(http.NotFoundHandler())
	closedURL := closed.URL
	closed.Close()

	cases := []struct {
		name    string
		consult string // "" = environment without consult service (beta)
		body    string
		want    string
	}{
		{name: "beta has no consult service", want: "no permite consultar"},
		{name: "network error", consult: closedURL, want: "no pudimos consultar"},
		{name: "no CDR yet", consult: "server", body: statusCdrResponse("0127", "El ticket no existe", nil), want: "0127"},
		{name: "SOAP fault", consult: "server", body: `<soap-env:Envelope xmlns:soap-env="http://schemas.xmlsoap.org/soap/envelope/"><soap-env:Body><soap-env:Fault><faultcode>soap-env:Client.0109</faultcode><faultstring>El sistema no puede responder su solicitud</faultstring></soap-env:Fault></soap-env:Body></soap-env:Envelope>`, want: "no pudimos consultar"},
		{name: "CDR of other document", consult: "server", body: statusCdrResponse("0004", "La constancia existe", cdrFor(t, "0", "F001-21", "20999999999")), want: "datos distintos"},
		{name: "CDR of other number", consult: "server", body: statusCdrResponse("0004", "La constancia existe", cdrFor(t, "0", "F001-22", "20100047218")), want: "datos distintos"},
	}
	for _, c := range cases {
		t.Run(c.name, func(t *testing.T) {
			server := consult(c.body)
			endpoint := c.consult
			if endpoint == "server" {
				endpoint = server.URL
			}
			p := New().WithEndpoints(server.URL, server.URL)
			if endpoint != "" {
				p = p.WithConsultEndpoints(endpoint, endpoint)
			}
			result, err := p.Issue(context.Background(), d)
			var unconfirmed *ports.UnconfirmedError
			if !errors.As(err, &unconfirmed) || result.Status == domain.StatusRejected || !strings.Contains(unconfirmed.Message, c.want) {
				t.Fatalf("want retryable %q, got %+v %v", c.want, result, err)
			}
			if result.DigestValue == "" || len(result.Files) != 1 {
				t.Fatalf("the signed XML is kept for the retry: %+v", result)
			}
		})
	}

	// The CDR SUNAT holds decides: observed and rejected outcomes are real.
	observed := consult(statusCdrResponse("0004", "La constancia existe", cdrFor(t, "0", "F001-21", "20100047218", "4252 - observación")))
	result, err := New().WithEndpoints(observed.URL, observed.URL).WithConsultEndpoints(observed.URL, observed.URL).Issue(context.Background(), d)
	if err != nil || result.Status != domain.StatusObserved || !strings.Contains(result.Message, "4252") {
		t.Fatalf("observed CDR: %+v %v", result, err)
	}
	rejected := consult(statusCdrResponse("0004", "La constancia existe", cdrFor(t, "2017", "F001-21", "20100047218")))
	result, err = New().WithEndpoints(rejected.URL, rejected.URL).WithConsultEndpoints(rejected.URL, rejected.URL).Issue(context.Background(), d)
	if err != nil || result.Status != domain.StatusRejected || result.Code != "2017" || len(result.Files) != 2 {
		t.Fatalf("rejected CDR: %+v %v", result, err)
	}
}

// Genuine rejections 2000-3999 stay final without consulting SUNAT.
func TestGenuineRejectionsStayRejected(t *testing.T) {
	d := invoiceDocument(t)
	for _, code := range []string{"2017", "2800", "3105"} {
		consults := 0
		server := soapServer(t, 500, func(r *http.Request) string {
			if r.Header.Get("SOAPAction") != "urn:sendBill" {
				consults++
			}
			return `<soap-env:Envelope xmlns:soap-env="http://schemas.xmlsoap.org/soap/envelope/"><soap-env:Body><soap-env:Fault><faultcode>soap-env:Client.` + code + `</faultcode><faultstring>Rechazo ` + code + `</faultstring></soap-env:Fault></soap-env:Body></soap-env:Envelope>`
		})
		result, err := New().WithEndpoints(server.URL, server.URL).WithConsultEndpoints(server.URL, server.URL).Issue(context.Background(), d)
		if err != nil || result.Status != domain.StatusRejected || result.Code != code || consults != 0 {
			t.Fatalf("code %s: %+v %v consults=%d", code, result, err, consults)
		}
	}
}
