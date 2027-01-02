package sender

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"reflect"
	"strings"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/mailing/domain"
)

type cloudflareRoundTrip func(*http.Request) (*http.Response, error)

func (f cloudflareRoundTrip) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestCloudflareSend(t *testing.T) {
	const recipient = "ana@example.test"
	const link = "https://admin.example.test/establecer-contrasena#token=test"
	for _, tc := range []struct {
		name, response string
		status         int
		wantError      bool
		rejected       bool
	}{
		{"delivered", `{"success":true,"result":{"delivered":["ana@example.test"]}}`, 200, false, false},
		{"queued", `{"success":true,"result":{"queued":["ANA@example.test"]}}`, 200, false, false},
		{"bounce", `{"success":true,"result":{"permanent_bounces":["ana@example.test"]}}`, 200, true, true},
		{"suppressed", `{"success":true,"result":{"suppressed_recipients":["ana@example.test"]}}`, 200, true, true},
		{"suppression error", `{"success":false,"errors":[{"code":10205}]}`, 400, true, true},
		{"forbidden", `{"success":false,"errors":[{"code":10102,"message":"` + link + `"}]}`, 403, true, false},
		{"throttled", `{"success":false,"errors":[{"code":10004}]}`, 429, true, false},
		{"empty result", `{"success":true,"result":{}}`, 200, true, false},
		{"malformed", `{"success":`, 200, true, false},
		{"redirect", "", 307, true, false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			sender := &Cloudflare{AccountID: strings.Repeat("a", 32), APIToken: "test-token", From: "acceso@example.test"}
			attempts := 0
			sender.Client = &http.Client{Transport: cloudflareRoundTrip(func(r *http.Request) (*http.Response, error) {
				attempts++
				if r.URL.String() != "https://api.cloudflare.com/client/v4/accounts/"+sender.AccountID+"/email/sending/send" ||
					r.Method != http.MethodPost || r.Header.Get("Authorization") != "Bearer test-token" ||
					r.Header.Get("Content-Type") != "application/json" {
					t.Fatalf("invalid Cloudflare request: %s %s", r.Method, r.URL)
				}
				var got map[string]string
				if err := json.NewDecoder(r.Body).Decode(&got); err != nil {
					t.Fatal(err)
				}
				want := map[string]string{"from": sender.From, "to": recipient, "subject": "Activa tu cuenta", "text": link}
				if !reflect.DeepEqual(got, want) {
					t.Fatalf("payload=%v want %v", got, want)
				}
				return &http.Response{
					StatusCode: tc.status, Body: io.NopCloser(strings.NewReader(tc.response)),
					Header: http.Header{"Location": {"https://other.example.test"}},
				}, nil
			})}
			err := sender.Send(context.Background(), recipient, "Activa tu cuenta", link)
			if (err != nil) != tc.wantError || errors.Is(err, domain.ErrRecipientRejected) != tc.rejected {
				t.Fatalf("unexpected error: %v", err)
			}
			if err != nil && strings.Contains(err.Error(), link) {
				t.Fatal("provider echoed the credential link")
			}
			if attempts != 1 {
				t.Fatalf("expected one request, got %d", attempts)
			}
		})
	}
}

func TestCloudflareFromEnvironment(t *testing.T) {
	t.Setenv("MAILING_TRANSPORT", "cloudflare")
	t.Setenv("MAILING_CLOUDFLARE_ACCOUNT_ID", "invalid/account")
	t.Setenv("MAILING_CLOUDFLARE_API_TOKEN", "test-token")
	t.Setenv("MAILING_CLOUDFLARE_SENDER", "acceso@example.test")
	if FromEnvironment().Available() {
		t.Fatal("an invalid account ID must disable the sender")
	}
	t.Setenv("MAILING_CLOUDFLARE_ACCOUNT_ID", strings.Repeat("a", 32))
	if got, ok := FromEnvironment().(*Cloudflare); !ok || !got.Available() {
		t.Fatal("expected configured Cloudflare sender")
	}
}

func TestCloudflareSendHTMLIncludesTextAndHTML(t *testing.T) {
	sender := &Cloudflare{AccountID: strings.Repeat("a", 32), APIToken: "test-token", From: "acceso@example.test"}
	sender.Client = &http.Client{Transport: cloudflareRoundTrip(func(r *http.Request) (*http.Response, error) {
		var got map[string]string
		if err := json.NewDecoder(r.Body).Decode(&got); err != nil {
			t.Fatal(err)
		}
		want := map[string]string{
			"from":    sender.From,
			"to":      "ana@example.test",
			"subject": "Bienvenido a FudIA",
			"text":    "texto plano",
			"html":    "<p>hola</p>",
		}
		if !reflect.DeepEqual(got, want) {
			t.Fatalf("payload=%v want %v", got, want)
		}
		return &http.Response{
			StatusCode: 200,
			Body:       io.NopCloser(strings.NewReader(`{"success":true,"result":{"delivered":["ana@example.test"]}}`)),
		}, nil
	})}
	if err := sender.SendHTML(context.Background(), "ana@example.test", "Bienvenido a FudIA", "texto plano", "<p>hola</p>"); err != nil {
		t.Fatal(err)
	}
}
