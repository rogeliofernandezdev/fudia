package providerhttp

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
	"net/url"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

type Client struct {
	base  string
	token string
	http  *http.Client
}

func New(base, token string) *Client {
	return &Client{base: base, token: token, http: externalClient}
}

func NewWithLocalWarigoo(base, token, allowedBasePath string) *Client {
	if allowed := domain.LocalWarigooBasePath(allowedBasePath); allowed != "" && base == allowed {
		return &Client{base: base, token: token, http: localWarigooClient}
	}
	return New(base, token)
}

var externalClient = &http.Client{
	Timeout:       12 * time.Second,
	Transport:     &http.Transport{DialContext: dialPublic, ForceAttemptHTTP2: true, IdleConnTimeout: 60 * time.Second},
	CheckRedirect: func(*http.Request, []*http.Request) error { return http.ErrUseLastResponse },
}

var localWarigooClient = &http.Client{
	Timeout:       12 * time.Second,
	Transport:     &http.Transport{DialContext: dialLocalWarigoo, IdleConnTimeout: 60 * time.Second},
	CheckRedirect: externalClient.CheckRedirect,
}

func (c *Client) Connect(ctx context.Context, code, location string) (string, string, error) {
	var out struct {
		ConnectionID string `json:"connectionId"`
		BusinessName string `json:"businessName"`
	}
	status, err := c.request(ctx, "/connections/confirm", map[string]string{"pairingCode": code, "externalLocationId": location}, &out)
	if err != nil {
		if status == 404 || status == 409 || status == 400 {
			return "", "", apperror.New(apperror.Conflict, "delivery_pairing_rejected", "El proveedor rechazó el código. Verifica el local o solicita un código nuevo.")
		}
		return "", "", apperror.New(apperror.Unavailable, "delivery_provider_unavailable", "No pudimos conectar con el proveedor. Intenta otra vez.")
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
	return permanent, apperror.New(apperror.Unavailable, "delivery_publication_pending", "La confirmación del proveedor está pendiente.")
}

func (c *Client) request(ctx context.Context, path string, input any, output any) (int, error) {
	return c.exchange(ctx, http.MethodPost, path, input, output)
}

func (c *Client) Capabilities(ctx context.Context, connection string) (domain.Capabilities, int, error) {
	path := "/capabilities"
	if connection != "" {
		path += "?connectionId=" + url.QueryEscape(connection)
	}
	var result domain.Capabilities
	status, err := c.exchange(ctx, http.MethodGet, path, nil, &result)
	return result, status, err
}

func (c *Client) exchange(ctx context.Context, method, path string, input, output any) (int, error) {
	var body io.Reader
	if input != nil {
		payload, err := json.Marshal(input)
		if err != nil {
			return 0, err
		}
		body = bytes.NewReader(payload)
	}
	request, err := http.NewRequestWithContext(ctx, method, c.base+path, body)
	if err != nil {
		return 0, err
	}
	request.Header.Set("Accept", "application/json")
	if input != nil {
		request.Header.Set("Content-Type", "application/json")
	}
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
	decoder := json.NewDecoder(limited)
	if err := decoder.Decode(&envelope); err != nil {
		return response.StatusCode, err
	}
	if err := decoder.Decode(new(any)); err != io.EOF {
		return response.StatusCode, errors.New("invalid provider response")
	}
	return response.StatusCode, nil
}

func (c *Client) UpdateStock(ctx context.Context, input domain.StockSnapshot) (domain.StockResult, int, error) {
	var out domain.StockResult
	status, err := c.exchange(ctx, http.MethodPut, "/inventory/availability", input, &out)
	return out, status, err
}

func SandboxClient() *http.Client {
	client := *externalClient
	return &client
}

func (c *Client) UpdateOrderProgress(ctx context.Context, input domain.OrderProgress) (domain.StockResult, int, error) {
	var out domain.StockResult
	status, err := c.exchange(ctx, http.MethodPut, "/orders/"+url.PathEscape(input.ExternalOrderID)+"/status", input, &out)
	return out, status, err
}

func (c *Client) UpdatePrice(ctx context.Context, input domain.PriceSnapshot) (domain.StockResult, int, error) {
	var out domain.StockResult
	status, err := c.exchange(ctx, http.MethodPut, "/catalog/prices", input, &out)
	return out, status, err
}
