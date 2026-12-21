package rappi

import (
	"bytes"
	"context"
	"encoding/json"
	"net/http"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/transport/vendorhttp"
)

const sandbox = "https://api.dev.rappi.com"

type Adapter struct{ Client *http.Client }

func (a Adapter) Check(ctx context.Context, in domain.VendorCredentials) domain.VendorCheck {
	payload, _ := json.Marshal(map[string]string{"client_id": in.Account, "client_secret": in.Secret})
	var token struct {
		Value string `json:"access_token"`
	}
	status, err := vendorhttp.ReadJSON(ctx, a.Client, http.MethodPost, sandbox+"/restaurants/auth/v1/token/login/integrations/", bytes.NewReader(payload),
		map[string]string{"Content-Type": "application/json"}, &token)
	if err != nil || strings.TrimSpace(token.Value) == "" {
		return failure(status, "authentication_failed")
	}
	if in.Store == "" {
		return domain.VendorCheck{State: "authenticated", HTTPStatus: status}
	}
	var stores []struct {
		Integration string `json:"integrationId"`
		Rappi       string `json:"rappiId"`
	}
	status, err = vendorhttp.ReadJSON(ctx, a.Client, http.MethodGet, sandbox+"/api/v2/restaurants-integrations-public-api/stores-pa",
		nil, map[string]string{"x-authorization": "Bearer " + token.Value}, &stores)
	if err != nil || stores == nil {
		return failure(status, "stores_unconfirmed")
	}
	for _, store := range stores {
		if store.Integration == in.Store || store.Rappi == in.Store {
			return domain.VendorCheck{State: "store_verified", HTTPStatus: status}
		}
	}
	return domain.VendorCheck{State: "store_not_found", HTTPStatus: status}
}

func failure(status int, state string) domain.VendorCheck {
	if status == 0 {
		state = "unreachable"
	}
	if status == 200 {
		state = "invalid_response"
	}
	return domain.VendorCheck{State: state, HTTPStatus: status}
}
