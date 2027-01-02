package sender

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"regexp"
	"strings"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/mailing/domain"
)

var cloudflareAccountID = regexp.MustCompile(`^[0-9a-fA-F]{32}$`)

// Cloudflare uses the Email Sending REST API from any backend.
type Cloudflare struct {
	AccountID, APIToken, From string
	Client                    *http.Client
}

func (c *Cloudflare) Describe() string { return "Cloudflare Email Sending" }

func (c *Cloudflare) Available() bool {
	return cloudflareAccountID.MatchString(c.AccountID) && c.APIToken != "" && domain.ValidRecipient(c.From)
}

func (c *Cloudflare) Send(ctx context.Context, recipient, subject, body string) error {
	return c.send(ctx, recipient, subject, body, "")
}

func (c *Cloudflare) SendHTML(ctx context.Context, recipient, subject, text, html string) error {
	return c.send(ctx, recipient, subject, text, html)
}

func (c *Cloudflare) send(ctx context.Context, recipient, subject, text, html string) error {
	if !c.Available() {
		return fmt.Errorf("cloudflare email transport not configured")
	}
	body := map[string]string{
		"from": c.From, "to": recipient, "subject": subject, "text": text,
	}
	if html != "" {
		body["html"] = html
	}
	payload, err := json.Marshal(body)
	if err != nil {
		return err
	}
	endpoint := "https://api.cloudflare.com/client/v4/accounts/" + c.AccountID + "/email/sending/send"
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, endpoint, bytes.NewReader(payload))
	if err != nil {
		return err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+c.APIToken)
	client := http.Client{Timeout: 15 * time.Second}
	if c.Client != nil {
		client = *c.Client
	}
	// Keep the bearer token and message body on the fixed Cloudflare origin.
	client.CheckRedirect = func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }
	response, err := client.Do(request)
	if err != nil {
		return fmt.Errorf("cloudflare email api: %w", err)
	}
	defer response.Body.Close()

	var envelope struct {
		Success bool
		Errors  []struct{ Code int }
		Result  struct {
			Delivered            []string
			Queued               []string
			PermanentBounces     []string `json:"permanent_bounces"`
			SuppressedRecipients []string `json:"suppressed_recipients"`
		}
	}
	decodeErr := json.NewDecoder(io.LimitReader(response.Body, 64<<10)).Decode(&envelope)
	if response.StatusCode >= 200 && response.StatusCode < 300 && decodeErr != nil {
		return fmt.Errorf("invalid cloudflare email response")
	}
	if response.StatusCode < 200 || response.StatusCode >= 300 || !envelope.Success {
		if decodeErr == nil && len(envelope.Errors) > 0 {
			code := envelope.Errors[0].Code
			if code == 10205 {
				return domain.ErrRecipientRejected
			}
			return fmt.Errorf("cloudflare email api: HTTP %d, code %d", response.StatusCode, code)
		}
		// Provider messages could echo addresses or the private link.
		return fmt.Errorf("cloudflare email api did not accept the send (HTTP %d)", response.StatusCode)
	}
	if includesRecipient(envelope.Result.PermanentBounces, recipient) || includesRecipient(envelope.Result.SuppressedRecipients, recipient) {
		return domain.ErrRecipientRejected
	}
	if !includesRecipient(envelope.Result.Delivered, recipient) && !includesRecipient(envelope.Result.Queued, recipient) {
		return fmt.Errorf("cloudflare email api did not accept the recipient")
	}
	return nil
}

func includesRecipient(addresses []string, recipient string) bool {
	for _, address := range addresses {
		if strings.EqualFold(address, recipient) {
			return true
		}
	}
	return false
}
