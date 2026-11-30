package httpapi

import (
	"context"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
)

// A company profile only offers and accepts what the platform operates:
// countries with an active WhatsApp channel, each with its own currency.
func TestFiscalProfilesOnlyUseCountriesEnabledByThePlatform(t *testing.T) {
	pool := integrationPool(t)
	ctx := context.Background()
	api := New(pool)
	s := seedInventoryScope(t, pool)
	var disabled bool
	if err := pool.QueryRow(ctx, `SELECT NOT EXISTS(SELECT 1 FROM platform_whatsapp_channels WHERE country_code IN ('AF','AR') AND active AND superseded_by IS NULL)`).Scan(&disabled); err != nil || !disabled {
		t.Skipf("AF and AR must have no active channel in this database (%v)", err)
	}
	const phone = "+999000000077"
	if _, err := pool.Exec(ctx, `
		INSERT INTO platform_whatsapp_channels(country_code,phone_number,display_name,active,provider_key,routing_key)
		VALUES('CO',$1,'Integration Test CO',true,$1,$1)
		ON CONFLICT(country_code) WHERE superseded_by IS NULL DO NOTHING`, phone); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM platform_whatsapp_channels WHERE phone_number=$1`, phone)
	})
	var peProfile string
	if err := pool.QueryRow(ctx, `SELECT id FROM organization_fiscal_profiles WHERE organization_id=$1 AND is_default`, s.OrganizationID).Scan(&peProfile); err != nil {
		t.Fatal(err)
	}
	var legacyProfile string
	if err := pool.QueryRow(ctx, `
		INSERT INTO organization_fiscal_profiles(organization_id,country_code,currency,currency_symbol,currency_position,currency_decimals,tax_name,tax_rate,tax_included,is_default)
		VALUES($1,'AF','USD','$','before',2,'VAT',0.10,false,false) RETURNING id`, s.OrganizationID).Scan(&legacyProfile); err != nil {
		t.Fatal(err)
	}
	h := api.handlers.Organizations
	request := func(handler http.HandlerFunc, method, id, body string, want int) *httptest.ResponseRecorder {
		t.Helper()
		r := httptest.NewRequest(method, "/v1/admin/fiscal-profiles", strings.NewReader(body))
		r = r.WithContext(context.WithValue(r.Context(), scopeKey{}, s))
		r.SetPathValue("id", id)
		w := httptest.NewRecorder()
		handler(w, r)
		if w.Code != want {
			t.Fatalf("%s %s %s: want %d, got %d %s", method, id, body, want, w.Code, w.Body.String())
		}
		return w
	}
	profile := func(country, currency string, isDefault bool) string {
		body, _ := json.Marshal(map[string]any{"country": country, "currency": currency, "currencyPosition": "before", "taxName": "IVA", "taxRate": "0.19", "taxIncluded": true, "default": isDefault})
		return string(body)
	}
	options := func() (countries map[string]bool, currencies map[string]bool) {
		t.Helper()
		var page struct {
			Countries []struct {
				Code string `json:"code"`
			} `json:"countryOptions"`
			Currencies []struct {
				Code string `json:"code"`
			} `json:"currencyOptions"`
		}
		if err := json.Unmarshal(request(h.ListFiscalProfiles, "GET", "", "", 200).Body.Bytes(), &page); err != nil {
			t.Fatal(err)
		}
		countries, currencies = map[string]bool{}, map[string]bool{}
		for _, c := range page.Countries {
			countries[c.Code] = true
		}
		for _, c := range page.Currencies {
			currencies[c.Code] = true
		}
		return countries, currencies
	}

	// The form lists enabled countries the company does not use yet.
	countries, currencies := options()
	if countries["PE"] || countries["AF"] || !countries["CO"] || !currencies["COP"] || currencies["AFN"] || currencies["JPY"] {
		t.Fatalf("options: countries %v currencies %v", countries, currencies)
	}

	// A country the platform does not operate, or another currency, is rejected.
	request(h.CreateFiscalProfile, "POST", "", profile("AR", "ARS", false), 400)
	request(h.CreateFiscalProfile, "POST", "", profile("CO", "USD", false), 400)
	request(h.UpdateFiscalProfile, "PATCH", peProfile, profile("PE", "USD", true), 400)
	request(h.CreateFiscalProfile, "POST", "", profile("CO", "COP", false), 201)
	if countries, _ = options(); countries["CO"] {
		t.Fatalf("CO is already used: %v", countries)
	}

	// A profile created before the rule keeps its own country and currency.
	request(h.UpdateFiscalProfile, "PATCH", legacyProfile, profile("AF", "USD", false), 204)
	request(h.UpdateFiscalProfile, "PATCH", legacyProfile, profile("AF", "AFN", false), 400)

	// The company-wide settings follow the same rule.
	settings := func(body string, want int) {
		t.Helper()
		r := httptest.NewRequest("PATCH", "/v1/admin/settings", strings.NewReader(body))
		r = r.WithContext(context.WithValue(r.Context(), scopeKey{}, s))
		w := httptest.NewRecorder()
		h.UpdateOrgSettings(w, r)
		if w.Code != want {
			t.Fatalf("settings %s: want %d, got %d %s", body, want, w.Code, w.Body.String())
		}
	}
	settings(`{"country":"PE","currency":"USD","currencyPosition":"before","taxName":"IGV","taxRate":0.18,"taxIncluded":false}`, 400)
	settings(`{"country":"PE","currency":"PEN","currencyPosition":"before","taxName":"IGV","taxRate":0.18,"taxIncluded":false}`, 200)
}
