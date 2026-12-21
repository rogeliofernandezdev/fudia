package pedidosya

import (
	"context"
	"net/http"
	"net/url"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/transport/vendorhttp"
)

const sandbox = "https://integration-middleware.stg.restaurant-partners.com"

type Adapter struct{ Client *http.Client }

// Check verifies the documented POS Middleware login. Chain and vendor
// authorization are separate from successful OAuth authentication.
func (a Adapter) Check(ctx context.Context, in domain.VendorCredentials) domain.VendorCheck {
	form := url.Values{"grant_type": {"client_credentials"}, "username": {in.Account}, "password": {in.Secret}}
	var token struct {
		Value string `json:"access_token"`
	}
	status, err := vendorhttp.ReadJSON(ctx, a.Client, http.MethodPost, sandbox+"/v2/login", strings.NewReader(form.Encode()),
		map[string]string{"Content-Type": "application/x-www-form-urlencoded"}, &token)
	state := "authenticated"
	switch {
	case status == 0:
		state = "unreachable"
	case status != 200:
		state = "authentication_failed"
	case err != nil || strings.TrimSpace(token.Value) == "":
		state = "invalid_response"
	}
	return domain.VendorCheck{State: state, HTTPStatus: status}
}
