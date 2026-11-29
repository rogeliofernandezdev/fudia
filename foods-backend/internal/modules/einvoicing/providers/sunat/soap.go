package sunat

import (
	"archive/zip"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/xml"
	"errors"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strconv"
	"strings"

	"github.com/beevik/etree"
)

// fault is a SOAP fault from SUNAT; Code is the numeric SUNAT code when present.
type fault struct {
	Code    int
	Message string
}

func (f *fault) Error() string { return fmt.Sprintf("SUNAT %04d: %s", f.Code, f.Message) }

// cdr is SUNAT's ApplicationResponse (constancia de recepción).
type cdr struct {
	ResponseCode string
	Description  string
	Notes        []string
	// DocumentID (serie-número) and RecipientID (buyer's document) identify
	// the document the CDR answers; empty when SUNAT omits them.
	DocumentID  string
	RecipientID string
}

var faultCode = regexp.MustCompile(`(\d{4})`)

func zipFile(name string, content []byte) ([]byte, error) {
	var buf bytes.Buffer
	w := zip.NewWriter(&buf)
	f, err := w.Create(name)
	if err != nil {
		return nil, err
	}
	if _, err = f.Write(content); err != nil {
		return nil, err
	}
	if err = w.Close(); err != nil {
		return nil, err
	}
	return buf.Bytes(), nil
}

func escape(value string) string {
	var b strings.Builder
	_ = xml.EscapeText(&b, []byte(value))
	return b.String()
}

// soapCall posts one operation with WS-Security (SOL user) and returns the
// parsed answer; a SOAP fault is returned as *fault.
func soapCall(ctx context.Context, client *http.Client, endpoint, action, username, password, body string) (*etree.Document, int, error) {
	envelope := `<soapenv:Envelope xmlns:soapenv="http://schemas.xmlsoap.org/soap/envelope/" xmlns:ser="http://service.sunat.gob.pe" xmlns:wsse="http://docs.oasis-open.org/wss/2004/01/oasis-200401-wss-wssecurity-secext-1.0.xsd">` +
		`<soapenv:Header><wsse:Security><wsse:UsernameToken><wsse:Username>` + escape(username) + `</wsse:Username><wsse:Password>` + escape(password) + `</wsse:Password></wsse:UsernameToken></wsse:Security></soapenv:Header>` +
		`<soapenv:Body>` + body + `</soapenv:Body></soapenv:Envelope>`
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, strings.NewReader(envelope))
	if err != nil {
		return nil, 0, err
	}
	request.Header.Set("Content-Type", "text/xml; charset=utf-8")
	request.Header.Set("SOAPAction", "urn:"+action)
	response, err := client.Do(request)
	if err != nil {
		return nil, 0, fmt.Errorf("no se pudo conectar con SUNAT: %w", err)
	}
	defer response.Body.Close()
	raw, err := io.ReadAll(io.LimitReader(response.Body, 10<<20))
	if err != nil {
		return nil, response.StatusCode, err
	}
	doc, err := parseSOAP(response.StatusCode, raw)
	return doc, response.StatusCode, err
}

// sendBill posts the zipped, signed document and returns the zipped CDR.
func sendBill(ctx context.Context, client *http.Client, endpoint, username, password, fileName string, content []byte) ([]byte, error) {
	doc, status, err := soapCall(ctx, client, endpoint, "sendBill", username, password,
		`<ser:sendBill><fileName>`+escape(fileName)+`</fileName><contentFile>`+base64.StdEncoding.EncodeToString(content)+`</contentFile></ser:sendBill>`)
	if err != nil {
		return nil, err
	}
	return applicationResponse(status, doc)
}

// cdrStatus is billConsultService's statusCdr: Content is the zipped CDR,
// empty when SUNAT has none to give (Code/Message say why).
type cdrStatus struct {
	Code    string
	Message string
	Content []byte
}

// getStatusCdr asks SUNAT for the CDR of a document it already registered,
// with the same SOL user as sendBill.
func getStatusCdr(ctx context.Context, client *http.Client, endpoint, username, password, ruc, fiscalCode, series string, number int) (cdrStatus, error) {
	doc, _, err := soapCall(ctx, client, endpoint, "getStatusCdr", username, password,
		`<ser:getStatusCdr><rucComprobante>`+escape(ruc)+`</rucComprobante><tipoComprobante>`+escape(fiscalCode)+`</tipoComprobante>`+
			`<serieComprobante>`+escape(series)+`</serieComprobante><numeroComprobante>`+strconv.Itoa(number)+`</numeroComprobante></ser:getStatusCdr>`)
	if err != nil {
		return cdrStatus{}, err
	}
	out := cdrStatus{Code: strings.TrimSpace(elementText(doc.Root(), "statusCode")), Message: strings.TrimSpace(elementText(doc.Root(), "statusMessage"))}
	if encoded := strings.TrimSpace(elementText(doc.Root(), "content")); encoded != "" {
		if out.Content, err = base64.StdEncoding.DecodeString(encoded); err != nil {
			return cdrStatus{}, fmt.Errorf("constancia de SUNAT ilegible: %w", err)
		}
	}
	return out, nil
}

func parseSOAP(status int, body []byte) (*etree.Document, error) {
	doc := etree.NewDocument()
	if err := doc.ReadFromBytes(body); err != nil {
		snippet := strings.TrimSpace(string(body))
		if len(snippet) > 200 {
			snippet = snippet[:200]
		}
		return nil, fmt.Errorf("SUNAT respondió HTTP %d sin XML válido: %s", status, snippet)
	}
	if f := doc.FindElement("//Fault"); f != nil {
		codeText, message := elementText(f, "faultcode"), elementText(f, "faultstring")
		code := 0
		if match := faultCode.FindString(codeText); match != "" {
			code, _ = strconv.Atoi(match)
		} else if match := faultCode.FindString(message); match != "" {
			code, _ = strconv.Atoi(match)
		}
		return nil, &fault{Code: code, Message: strings.TrimSpace(message)}
	}
	return doc, nil
}

func applicationResponse(status int, doc *etree.Document) ([]byte, error) {
	encoded := elementText(doc.Root(), "applicationResponse")
	if encoded == "" {
		return nil, fmt.Errorf("SUNAT respondió HTTP %d sin constancia de recepción", status)
	}
	return base64.StdEncoding.DecodeString(strings.TrimSpace(encoded))
}

func elementText(parent *etree.Element, tag string) string {
	if parent == nil {
		return ""
	}
	if el := parent.FindElement("//" + tag); el != nil {
		return el.Text()
	}
	return ""
}

// readCDR unzips and parses the ApplicationResponse.
func readCDR(zipped []byte) (cdr, error) {
	var out cdr
	reader, err := zip.NewReader(bytes.NewReader(zipped), int64(len(zipped)))
	if err != nil {
		return out, err
	}
	for _, file := range reader.File {
		if !strings.HasSuffix(strings.ToLower(file.Name), ".xml") {
			continue
		}
		rc, err := file.Open()
		if err != nil {
			return out, err
		}
		content, err := io.ReadAll(io.LimitReader(rc, 5<<20))
		rc.Close()
		if err != nil {
			return out, err
		}
		doc := etree.NewDocument()
		if err := doc.ReadFromBytes(content); err != nil {
			return out, err
		}
		root := doc.Root()
		out.ResponseCode = strings.TrimSpace(elementText(root, "ResponseCode"))
		out.Description = strings.TrimSpace(elementText(root, "Description"))
		if el := root.FindElement("//DocumentResponse/DocumentReference/ID"); el != nil {
			out.DocumentID = strings.TrimSpace(el.Text())
		}
		if el := root.FindElement("//DocumentResponse/RecipientParty/PartyIdentification/ID"); el != nil {
			out.RecipientID = strings.TrimSpace(el.Text())
		}
		for _, note := range root.SelectElements("Note") {
			out.Notes = append(out.Notes, strings.TrimSpace(note.Text()))
		}
		return out, nil
	}
	return out, errors.New("la constancia de SUNAT no contiene XML")
}
