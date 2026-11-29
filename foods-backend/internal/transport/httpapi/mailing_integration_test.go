package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

type mailingSettingsView struct {
	Enabled   bool   `json:"enabled"`
	Transport string `json:"transport"`
	Items     []struct {
		Type        string `json:"type"`
		Label       string `json:"label"`
		Description string `json:"description"`
		Active      bool   `json:"active"`
	} `json:"items"`
}

// The mailing composition is exercised end to end against real PostgreSQL: the
// catalog comes from the migration seed, switches persist and the outbox
// stays silent while no transport is configured.
func TestPlatformMailingSettingsSwitchesAndOutbox(t *testing.T) {
	pool := integrationPool(t)
	api := New(pool)
	handler := api.handlers.Mailing
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `UPDATE mailing_settings SET active=true`)
	})

	getSettings := func() (mailingSettingsView, *httptest.ResponseRecorder) {
		t.Helper()
		rec := httptest.NewRecorder()
		handler.Settings(rec, httptest.NewRequest(http.MethodGet, "/v1/platform/mailing/settings", nil))
		var view mailingSettingsView
		if err := json.Unmarshal(rec.Body.Bytes(), &view); err != nil {
			t.Fatalf("settings decode: %v %s", err, rec.Body.String())
		}
		return view, rec
	}

	view, rec := getSettings()
	if rec.Code != 200 {
		t.Fatalf("settings status=%d body=%s", rec.Code, rec.Body.String())
	}
	if view.Enabled {
		t.Fatal("without MAILING_ENABLED nothing can be effectively on")
	}
	if len(view.Items) != 3 || view.Items[0].Type != "signup" || !view.Items[0].Active {
		t.Fatalf("catalog=%+v", view.Items)
	}
	if !strings.Contains(rec.Body.String(), "sin transporte configurado") {
		t.Fatalf("transport=%q", view.Transport)
	}

	// Toggle persists and responds with the updated catalog.
	patch := func(kind, body string) *httptest.ResponseRecorder {
		t.Helper()
		req := httptest.NewRequest(http.MethodPatch, "/v1/platform/mailing/settings/"+kind, strings.NewReader(body))
		req.SetPathValue("type", kind)
		rec := httptest.NewRecorder()
		handler.SetActive(rec, req)
		return rec
	}
	if rec = patch("signup", `{"active":false}`); rec.Code != 200 {
		t.Fatalf("toggle status=%d body=%s", rec.Code, rec.Body.String())
	}
	if view, _ = getSettings(); view.Items[0].Active {
		t.Fatal("toggle did not persist")
	}
	if rec = patch("newsletter", `{"active":true}`); rec.Code != 404 {
		t.Fatalf("uncataloged type status=%d", rec.Code)
	}
	if rec = patch("signup", `not-json`); rec.Code != 400 {
		t.Fatalf("invalid body status=%d", rec.Code)
	}

	// The outbox endpoint validates filters and answers paginated.
	messages := func(query string) *httptest.ResponseRecorder {
		req := httptest.NewRequest(http.MethodGet, "/v1/platform/mailing/messages"+query, nil)
		rec := httptest.NewRecorder()
		handler.Messages(rec, req)
		return rec
	}
	if rec = messages(""); rec.Code != 200 || !strings.Contains(rec.Body.String(), `"items"`) {
		t.Fatalf("messages status=%d body=%s", rec.Code, rec.Body.String())
	}
	if rec = messages("?status=bogus"); rec.Code != 400 {
		t.Fatalf("bogus status filter must 400, got %d", rec.Code)
	}
}
