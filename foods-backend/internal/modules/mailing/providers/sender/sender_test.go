package sender

import (
	"bufio"
	"context"
	"encoding/json"
	"net"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

// fakeSMTPServer acepta el diálogo mínimo y captura el mensaje recibido.
func fakeSMTPServer(t *testing.T) (address string, captured *capturedMail) {
	t.Helper()
	listener, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() { listener.Close() })
	captured = &capturedMail{}
	go func() {
		conn, err := listener.Accept()
		if err != nil {
			return
		}
		defer conn.Close()
		_ = conn.SetDeadline(time.Now().Add(5 * time.Second))
		reader := bufio.NewReader(conn)
		write := func(line string) { _, _ = conn.Write([]byte(line + "\r\n")) }
		write("220 fake.local ESMTP")
		dataMode := false
		var body strings.Builder
		for {
			line, err := reader.ReadString('\n')
			if err != nil {
				return
			}
			line = strings.TrimRight(line, "\r\n")
			if dataMode {
				if line == "." {
					dataMode = false
					captured.Body = body.String()
					write("250 OK")
					continue
				}
				body.WriteString(line + "\n")
				continue
			}
			switch {
			case strings.HasPrefix(line, "EHLO"), strings.HasPrefix(line, "HELO"):
				write("250-fake.local")
				write("250 OK")
			case strings.HasPrefix(line, "MAIL FROM:"):
				captured.From = strings.TrimPrefix(line, "MAIL FROM:")
				write("250 OK")
			case strings.HasPrefix(line, "RCPT TO:"):
				captured.To = strings.TrimPrefix(line, "RCPT TO:")
				write("250 OK")
			case line == "DATA":
				dataMode = true
				write("354 go ahead")
			case strings.HasPrefix(line, "SUBJECT:"):
				captured.Subject = strings.TrimSpace(strings.TrimPrefix(line, "SUBJECT:"))
			case line == "QUIT":
				write("221 bye")
				return
			default:
				write("250 OK")
			}
		}
	}()
	return listener.Addr().String(), captured
}

type capturedMail struct {
	From, To, Subject, Body string
}

func TestSMTPSendDeliversPlainText(t *testing.T) {
	address, captured := fakeSMTPServer(t)
	host, port, _ := net.SplitHostPort(address)
	transport := &SMTP{
		Host: host, Port: mustPort(t, port), From: "fudia@localhost",
		DialTimeout: 2 * time.Second, SendTimeout: 5 * time.Second,
	}
	if !transport.Available() {
		t.Fatal("configured transport must be available")
	}
	if err := transport.Send(context.Background(), "ana@fudia.app", "Bienvenido a Fudia · Prueba", "Hola, Ana.\n\nBienvenida."); err != nil {
		t.Fatal(err)
	}
	deadline := time.Now().Add(3 * time.Second)
	for captured.To == "" && time.Now().Before(deadline) {
		time.Sleep(20 * time.Millisecond)
	}
	if captured.To != "<ana@fudia.app>" && captured.To != "ana@fudia.app" {
		t.Fatalf("recipient=%q", captured.To)
	}
	if !strings.Contains(captured.Body, "Hola, Ana.") {
		t.Fatalf("body=%q", captured.Body)
	}
	if !strings.Contains(transport.Describe(), host) {
		t.Fatalf("description=%q", transport.Describe())
	}
}

func mustPort(t *testing.T, raw string) int {
	t.Helper()
	port := 0
	for _, c := range raw {
		if c < '0' || c > '9' {
			t.Fatalf("bad port %q", raw)
		}
		port = port*10 + int(c-'0')
	}
	return port
}

func TestHTTPSendPostsBrevoCompatiblePayload(t *testing.T) {
	var received struct {
		Sender      map[string]string   `json:"sender"`
		To          []map[string]string `json:"to"`
		Subject     string              `json:"subject"`
		TextContent string              `json:"textContent"`
	}
	var apiKey string
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		apiKey = r.Header.Get("api-key")
		if err := json.NewDecoder(r.Body).Decode(&received); err != nil {
			t.Errorf("decode: %v", err)
		}
		w.WriteHeader(200)
	}))
	defer server.Close()
	transport := &HTTP{Endpoint: server.URL, APIKey: "test-key", From: "no-reply@fudia.app", Client: server.Client()}
	if err := transport.Send(context.Background(), "ana@fudia.app", "Fudia · Prueba", "cuerpo"); err != nil {
		t.Fatal(err)
	}
	if apiKey != "test-key" {
		t.Fatalf("api-key=%q", apiKey)
	}
	if received.Sender["email"] != "no-reply@fudia.app" || received.To[0]["email"] != "ana@fudia.app" {
		t.Fatalf("payload=%+v", received)
	}
	if received.Subject != "Fudia · Prueba" || received.TextContent != "cuerpo" {
		t.Fatalf("payload=%+v", received)
	}
	// SendHTML envía texto plano y HTML juntos para compatibilidad y entregabilidad.
	var receivedHTML struct {
		Subject     string `json:"subject"`
		TextContent string `json:"textContent"`
		HTMLContent string `json:"htmlContent"`
	}
	htmlServer := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if err := json.NewDecoder(r.Body).Decode(&receivedHTML); err != nil {
			t.Errorf("decode: %v", err)
		}
		w.WriteHeader(200)
	}))
	defer htmlServer.Close()
	htmlTransport := &HTTP{Endpoint: htmlServer.URL, APIKey: "test-key", From: "acceso@fudia-os.com", Client: htmlServer.Client()}
	if err := htmlTransport.SendHTML(context.Background(), "ana@fudia.app", "Bienvenido a FudIA", "texto", "<p>hola</p>"); err != nil {
		t.Fatal(err)
	}
	if receivedHTML.TextContent != "texto" || receivedHTML.HTMLContent != "<p>hola</p>" {
		t.Fatalf("html payload=%+v", receivedHTML)
	}
	// Un error del proveedor se reporta como fallo del envío.
	failing := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		w.WriteHeader(500)
	}))
	defer failing.Close()
	if err := (&HTTP{Endpoint: failing.URL, APIKey: "k", From: "x@y.z", Client: failing.Client()}).Send(context.Background(), "ana@fudia.app", "s", "b"); err == nil {
		t.Fatal("provider failure must surface")
	}
}

func TestUnavailableTransports(t *testing.T) {
	if (&SMTP{}).Available() {
		t.Fatal("unconfigured SMTP must be unavailable")
	}
	if (&HTTP{}).Available() {
		t.Fatal("unconfigured HTTP must be unavailable")
	}
}
