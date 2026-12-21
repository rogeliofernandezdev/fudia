package vendorhttp_test

import (
	"context"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/transport/pedidosya"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/transport/rappi"
)

type fakeTransport func(*http.Request) (*http.Response, error)

func (f fakeTransport) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func reply(status int, body string) *http.Response {
	return &http.Response{StatusCode: status, Body: io.NopCloser(strings.NewReader(body)), Header: http.Header{}}
}

func TestRappiSandboxAuthenticatesAndChecksTheAssignedStore(t *testing.T) {
	client := &http.Client{Transport: fakeTransport(func(req *http.Request) (*http.Response, error) {
		if req.URL.Host != "api.dev.rappi.com" {
			t.Fatal("request outside the documented sandbox")
		}
		switch req.URL.Path {
		case "/restaurants/auth/v1/token/login/integrations/":
			var in map[string]string
			err := json.NewDecoder(req.Body).Decode(&in)
			if err != nil || req.Method != "POST" || in["client_id"] != "account" || in["client_secret"] != "sample-secret" {
				t.Fatal("invalid Rappi login request")
			}
			return reply(200, `{"access_token":"mock-rappi-token"}`), nil
		case "/api/v2/restaurants-integrations-public-api/stores-pa":
			if req.Method != "GET" || req.Header.Get("x-authorization") != "Bearer mock-rappi-token" {
				t.Fatal("invalid Rappi store request")
			}
			return reply(200, `[{"integrationId":"fudia-test-1","rappiId":"900015","name":"Test store"}]`), nil
		default:
			t.Fatalf("unexpected path: %s", req.URL.Path)
			return nil, nil
		}
	})}
	a := rappi.Adapter{Client: client}
	for _, test := range []struct{ store, state string }{{"900015", "store_verified"}, {"900016", "store_not_found"}, {"", "authenticated"}} {
		out := a.Check(context.Background(), domain.VendorCredentials{Account: "account", Secret: "sample-secret", Store: test.store})
		if out.State != test.state {
			t.Fatalf("store %s: %v", test.store, out)
		}
	}
}

func TestPedidosYaSandboxUsesRestaurantPOSLogin(t *testing.T) {
	client := &http.Client{Transport: fakeTransport(func(req *http.Request) (*http.Response, error) {
		err := req.ParseForm()
		if err != nil || req.Method != "POST" || req.URL.Host != "integration-middleware.stg.restaurant-partners.com" ||
			req.URL.Path != "/v2/login" || req.Form.Get("grant_type") != "client_credentials" ||
			req.Form.Get("username") != "sample-client" || req.Form.Get("password") != "sample-password" {
			t.Fatal("invalid POS Middleware login request")
		}
		return reply(200, `{"access_token":"mock-platform-token"}`), nil
	})}
	out := pedidosya.Adapter{Client: client}.Check(context.Background(), domain.VendorCredentials{Account: "sample-client", Secret: "sample-password"})
	if out.State != "authenticated" {
		t.Fatalf("unexpected login result: %+v", out)
	}
}
