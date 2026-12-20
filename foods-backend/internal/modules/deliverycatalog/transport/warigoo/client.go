package warigoo

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"strings"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

type Client struct {
	base  string
	token string
	http  *http.Client
}

func New(base, token, callbackToken string) *Client {
	client := &Client{}
	u, err := url.Parse(strings.TrimSpace(base))
	if err != nil || u.User != nil || u.RawQuery != "" || u.Fragment != "" || u.Host == "" ||
		(u.Path != "" && u.Path != "/") || len(strings.TrimSpace(token)) < 32 || len(strings.TrimSpace(callbackToken)) < 32 ||
		strings.TrimSpace(token) == strings.TrimSpace(callbackToken) {
		return client
	}
	if u.Scheme != "https" && !(u.Scheme == "http" && (u.Hostname() == "127.0.0.1" || u.Hostname() == "localhost")) {
		return client
	}
	client.base = strings.TrimRight(u.String(), "/")
	client.token = strings.TrimSpace(token)
	client.http = &http.Client{Timeout: 12 * time.Second, CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse }}
	return client
}

func (c *Client) Enabled() bool { return c.http != nil }

func (c *Client) Connect(ctx context.Context, code, location string) (string, string, error) {
	var out struct {
		ConnectionID string `json:"connectionId"`
		BusinessName string `json:"businessName"`
	}
	status, err := c.request(ctx, "/connections/confirm", map[string]string{"pairingCode": code, "externalLocationId": location}, &out)
	if err != nil {
		if status == 404 || status == 409 || status == 400 {
			return "", "", apperror.New(apperror.Conflict, "warigoo_pairing_rejected", "WariGoo rechazó el código. Verifica el local o solicita un código nuevo.")
		}
		return "", "", apperror.New(apperror.Unavailable, "warigoo_unavailable", "No pudimos conectar con WariGoo. Intenta otra vez.")
	}
	return out.ConnectionID, out.BusinessName, nil
}

func (c *Client) Publish(ctx context.Context, p domain.Publication) (bool, error) {
	input := map[string]any{
		"connectionId": p.RemoteID, "externalLocationId": p.LocationID,
		"publicationId": p.ID, "externalProductId": p.ProductID,
		"name": p.Name, "description": p.Description, "appPrice": p.AppPrice, "isAvailable": p.IsAvailable,
	}
	status, err := c.request(ctx, "/catalog/publications", input, nil)
	if err == nil {
		return false, nil
	}
	permanent := status >= 400 && status < 500 && status != http.StatusTooManyRequests && status != http.StatusRequestTimeout
	return permanent, apperror.New(apperror.Unavailable, "warigoo_publication_pending", "La confirmación de WariGoo está pendiente.")
}

func (c *Client) request(ctx context.Context, path string, input any, output any) (int, error) {
	if !c.Enabled() {
		return 0, errors.New("provider disabled")
	}
	body, err := json.Marshal(input)
	if err != nil {
		return 0, err
	}
	request, err := http.NewRequestWithContext(ctx, http.MethodPost, c.base+"/api/v1/integrations/fudia"+path, bytes.NewReader(body))
	if err != nil {
		return 0, err
	}
	request.Header.Set("Content-Type", "application/json")
	request.Header.Set("Authorization", "Bearer "+c.token)
	response, err := c.http.Do(request)
	if err != nil {
		return 0, err
	}
	defer response.Body.Close()
	limited := io.LimitReader(response.Body, 16<<10)
	if response.StatusCode < 200 || response.StatusCode >= 300 {
		_, _ = io.Copy(io.Discard, limited)
		return response.StatusCode, errors.New("provider rejected request")
	}
	if output == nil {
		_, _ = io.Copy(io.Discard, limited)
		return response.StatusCode, nil
	}
	envelope := struct {
		Data any `json:"data"`
	}{Data: output}
	return response.StatusCode, json.NewDecoder(limited).Decode(&envelope)
}
