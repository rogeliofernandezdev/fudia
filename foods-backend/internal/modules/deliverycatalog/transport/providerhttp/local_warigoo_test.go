package providerhttp

import (
	"context"
	"net/http"
	"net/http/httptest"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
)

func TestLocalWarigooUsesOnlyConfiguredLoopback(t *testing.T) {
	const token = "synthetic-test-credential"
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if r.URL.Path != domain.DefaultProviderAPIPath+"/capabilities" || r.Header.Get("Authorization") != "Bearer "+token {
			t.Error("unexpected local provider request")
			http.Error(w, "unexpected request", http.StatusBadRequest)
			return
		}
		w.Header().Set("Content-Type", "application/json")
		_, _ = w.Write([]byte(`{"data":{"version":"1.0.0","operations":[]}}`))
	}))
	defer server.Close()
	base := server.URL + domain.DefaultProviderAPIPath
	client := NewWithLocalWarigoo(base, token, base)
	result, status, err := client.Capabilities(context.Background(), "")
	if err != nil || status != http.StatusOK || result.Version != "1.0.0" {
		t.Fatalf("local API was not reached: status=%d err=%v", status, err)
	}
	if _, _, err := NewWithLocalWarigoo(base, token, "").Capabilities(context.Background(), ""); err == nil {
		t.Fatal("public transport must reject unconfigured loopback")
	}
}
