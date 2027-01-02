// Package sender implements the mailing transports from environment
// configuration. Cloud Run blocks outbound SMTP ports, so production uses the
// HTTP API transport; SMTP stays for local review (MailHog) and self-hosting.
package sender

import (
	"bytes"
	"context"
	"crypto/tls"
	"encoding/json"
	"fmt"
	"io"
	"net"
	"net/http"
	"net/smtp"
	"os"
	"strconv"
	"strings"
	"time"
)

// SMTP sends plain-text mail with optional STARTTLS and AUTH.
type SMTP struct {
	Host, Username, Password, From string
	Port                           int
	DialTimeout, SendTimeout       time.Duration
}

func (s *SMTP) Describe() string {
	mode := "sin autenticación"
	if s.Username != "" {
		mode = "con autenticación"
	}
	return fmt.Sprintf("SMTP %s:%d (%s)", s.Host, s.Port, mode)
}

func (s *SMTP) Available() bool { return strings.TrimSpace(s.Host) != "" && s.Port > 0 }

func (s *SMTP) Send(ctx context.Context, recipient, subject, body string) error {
	if !s.Available() {
		return fmt.Errorf("smtp transport not configured")
	}
	dialTimeout := s.DialTimeout
	if dialTimeout <= 0 {
		dialTimeout = 5 * time.Second
	}
	sendTimeout := s.SendTimeout
	if sendTimeout <= 0 {
		sendTimeout = 30 * time.Second
	}
	_ = ctx
	address := net.JoinHostPort(s.Host, strconv.Itoa(s.Port))
	deadline := time.Now().Add(sendTimeout)
	conn, err := net.DialTimeout("tcp", address, dialTimeout)
	if err != nil {
		return fmt.Errorf("smtp dial: %w", err)
	}
	defer conn.Close()
	_ = conn.SetDeadline(deadline)
	client, err := smtp.NewClient(conn, s.Host)
	if err != nil {
		return fmt.Errorf("smtp greeting: %w", err)
	}
	defer client.Close()
	if ok, _ := client.Extension("STARTTLS"); ok {
		if err = client.StartTLS(&tls.Config{ServerName: s.Host}); err != nil {
			return fmt.Errorf("smtp starttls: %w", err)
		}
	}
	if s.Username != "" {
		if err = client.Auth(smtp.PlainAuth("", s.Username, s.Password, s.Host)); err != nil {
			return fmt.Errorf("smtp auth: %w", err)
		}
	}
	if err = client.Mail(s.From); err != nil {
		return fmt.Errorf("smtp mail from: %w", err)
	}
	if err = client.Rcpt(recipient); err != nil {
		return fmt.Errorf("smtp rcpt: %w", err)
	}
	writer, err := client.Data()
	if err != nil {
		return fmt.Errorf("smtp data: %w", err)
	}
	if _, err = writer.Write([]byte(buildRFC5322(s.From, recipient, subject, body))); err != nil {
		return fmt.Errorf("smtp write: %w", err)
	}
	if err = writer.Close(); err != nil {
		return fmt.Errorf("smtp close data: %w", err)
	}
	return client.Quit()
}

func buildRFC5322(from, recipient, subject, body string) string {
	var builder strings.Builder
	builder.WriteString("From: " + from + "\r\n")
	builder.WriteString("To: " + recipient + "\r\n")
	builder.WriteString("Subject: " + subject + "\r\n")
	builder.WriteString("Date: " + time.Now().Format(time.RFC1123Z) + "\r\n")
	builder.WriteString("MIME-Version: 1.0\r\n")
	builder.WriteString("Content-Type: text/plain; charset=UTF-8\r\n\r\n")
	builder.WriteString(strings.ReplaceAll(strings.ReplaceAll(body, "\r\n", "\n"), "\n", "\r\n"))
	return builder.String()
}

// HTTP posts Brevo-compatible JSON to an email API. Only the endpoint, key
// and sender address come from configuration; recipients come from callers.
type HTTP struct {
	Endpoint, APIKey, From string
	Client                 *http.Client
}

func (h *HTTP) Describe() string { return "HTTP " + h.Endpoint + " (compatible con Brevo)" }

func (h *HTTP) Available() bool {
	return strings.TrimSpace(h.Endpoint) != "" && strings.TrimSpace(h.APIKey) != ""
}

func (h *HTTP) Send(ctx context.Context, recipient, subject, body string) error {
	return h.send(ctx, recipient, subject, body, "")
}

func (h *HTTP) SendHTML(ctx context.Context, recipient, subject, text, html string) error {
	return h.send(ctx, recipient, subject, text, html)
}

func (h *HTTP) send(ctx context.Context, recipient, subject, text, html string) error {
	if !h.Available() {
		return fmt.Errorf("http transport not configured")
	}
	body := map[string]any{
		"sender":  map[string]string{"email": h.From, "name": "FudIA"},
		"to":      []map[string]string{{"email": recipient}},
		"subject": subject,
	}
	if text != "" {
		body["textContent"] = text
	}
	if html != "" {
		body["htmlContent"] = html
	}
	payload, err := json.Marshal(body)
	if err != nil {
		return err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, h.Endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("api-key", h.APIKey)
	client := h.Client
	if client == nil {
		client = &http.Client{Timeout: 15 * time.Second}
	}
	response, err := client.Do(request)
	if err != nil {
		return fmt.Errorf("http email api: %w", err)
	}
	defer response.Body.Close()
	if response.StatusCode < 200 || response.StatusCode > 299 {
		detail, _ := io.ReadAll(io.LimitReader(response.Body, 300))
		return fmt.Errorf("http email api status %d: %s", response.StatusCode, string(detail))
	}
	return nil
}

// Transport is the interface all senders satisfy; cmd/api injects it
// into the mailing service.
type Transport interface {
	Send(ctx context.Context, recipient, subject, body string) error
	Describe() string
	Available() bool
}

// FromEnvironment builds the transport selected by MAILING_TRANSPORT. A nil
// transport keeps every send skipped; MAILING_ENABLED remains the master
// kill-switch evaluated by the service.
func FromEnvironment() Transport {
	switch strings.ToLower(strings.TrimSpace(os.Getenv("MAILING_TRANSPORT"))) {
	case "smtp":
		port := 587
		if raw := strings.TrimSpace(os.Getenv("MAILING_SMTP_PORT")); raw != "" {
			if parsed, err := strconv.Atoi(raw); err == nil {
				port = parsed
			}
		}
		from := strings.TrimSpace(os.Getenv("MAILING_SMTP_FROM"))
		if from == "" {
			from = "fudia@localhost"
		}
		return &SMTP{
			Host:     strings.TrimSpace(os.Getenv("MAILING_SMTP_HOST")),
			Port:     port,
			Username: strings.TrimSpace(os.Getenv("MAILING_SMTP_USERNAME")),
			Password: os.Getenv("MAILING_SMTP_PASSWORD"),
			From:     from,
		}
	case "cloudflare":
		return &Cloudflare{
			AccountID: strings.TrimSpace(os.Getenv("MAILING_CLOUDFLARE_ACCOUNT_ID")),
			APIToken:  strings.TrimSpace(os.Getenv("MAILING_CLOUDFLARE_API_TOKEN")),
			From:      strings.TrimSpace(os.Getenv("MAILING_CLOUDFLARE_SENDER")),
		}
	case "http":
		from := strings.TrimSpace(os.Getenv("MAILING_HTTP_SENDER"))
		if from == "" {
			from = "acceso@fudia-os.com"
		}
		return &HTTP{
			Endpoint: strings.TrimSpace(os.Getenv("MAILING_HTTP_URL")),
			APIKey:   strings.TrimSpace(os.Getenv("MAILING_HTTP_KEY")),
			From:     from,
		}
	default:
		return nil
	}
}
