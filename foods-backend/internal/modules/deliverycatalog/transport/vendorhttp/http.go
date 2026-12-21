package vendorhttp

import (
	"context"
	"encoding/json"
	"errors"
	"io"
	"net/http"
)

func ReadJSON(ctx context.Context, client *http.Client, method, target string, body io.Reader, headers map[string]string, out any) (int, error) {
	req, err := http.NewRequestWithContext(ctx, method, target, body)
	if err != nil {
		return 0, errors.New("invalid sandbox request")
	}
	req.Header.Set("Accept", "application/json")
	for key, value := range headers {
		req.Header.Set(key, value)
	}
	response, err := client.Do(req)
	if err != nil {
		return 0, errors.New("sandbox unavailable")
	}
	defer response.Body.Close()
	if response.StatusCode != 200 {
		return response.StatusCode, errors.New("sandbox rejected request")
	}
	const maxSize = 256 << 10
	data, err := io.ReadAll(io.LimitReader(response.Body, maxSize+1))
	if err != nil || len(data) > maxSize || json.Unmarshal(data, out) != nil {
		return response.StatusCode, errors.New("invalid sandbox response")
	}
	return response.StatusCode, nil
}
