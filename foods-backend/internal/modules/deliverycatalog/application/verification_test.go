package application

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"strings"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/secretbox"
)

type probeResponse struct {
	status int
	body   domain.Capabilities
	err    error
}

func (p probeResponse) Capabilities(context.Context, string) (domain.Capabilities, int, error) {
	return p.body, p.status, p.err
}

type probeProvider struct {
	pairingProvider
	probeResponse
}

func TestAssessDistinguishesConnectivityAndCompatibility(t *testing.T) {
	caps := domain.Capabilities{Version: "1.2.0", Operations: []string{"connections.confirm", "catalog.publish"}}
	for _, test := range []struct {
		name, connection, level, code string
		response                      probeResponse
	}{
		{"network failure", "", "unreachable", "network", probeResponse{err: errors.New("offline")}},
		{"legacy provider", "", "reachable", "http_rejected", probeResponse{status: 404}},
		{"invalid json", "", "reachable", "invalid_response", probeResponse{status: 200, err: errors.New("invalid JSON")}},
		{"missing operation", "", "reachable", "capability_missing", probeResponse{status: 200, body: domain.Capabilities{Version: "1.0.0"}}},
		{"major version", "", "reachable", "version_unsupported", probeResponse{status: 200, body: domain.Capabilities{Version: "2.0.0"}}},
		{"unconfirmed store", "store-a", "reachable", "connection_unconfirmed", probeResponse{status: 200, body: caps}},
		{"compatible version", "", "declared", "ok", probeResponse{status: 200, body: caps}},
	} {
		t.Run(test.name, func(t *testing.T) {
			result := assess(context.Background(), test.response, test.connection)
			if result.Level != test.level || result.Code != test.code {
				t.Fatalf("unexpected assessment: %+v", result)
			}
		})
	}
}

func TestAssessProviderDraftTestsWithoutPersisting(t *testing.T) {
	ctx := context.Background()
	keys, err := secretbox.New(1, map[int][]byte{1: bytes.Repeat([]byte{1}, 32)})
	if err != nil {
		t.Fatal(err)
	}
	registry := testProviderRegistry{}
	var seenPath, seenToken string
	caps := domain.Capabilities{Version: "1.0.0", Operations: []string{"connections.confirm", "catalog.publish"}}
	service := New(nil, nil, registry, keys, func(path, token string) Provider {
		seenPath, seenToken = path, token
		return probeProvider{probeResponse: probeResponse{status: 200, body: caps}}
	}, false)

	draftToken := strings.Repeat("draft-out-", 4)
	result, err := service.AssessProviderDraft(ctx, domain.ProviderTestInput{
		Origin:        " https://warigoo.example/ ",
		OutboundToken: " " + draftToken + " ",
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Level != "declared" || result.Code != "ok" {
		t.Fatalf("unexpected verification: %+v", result)
	}
	if seenPath != "https://warigoo.example"+domain.DefaultProviderAPIPath || seenToken != draftToken {
		t.Fatalf("unexpected probe destination: path=%q token=%q", seenPath, seenToken)
	}
	if len(registry) != 0 {
		t.Fatal("draft test must not persist provider configuration")
	}

	if _, err := service.AssessProviderDraft(ctx, domain.ProviderTestInput{
		Origin:        "http://warigoo.example",
		OutboundToken: draftToken,
	}); err == nil {
		t.Fatal("non-https origin must be rejected")
	}
	if _, err := service.AssessProviderDraft(ctx, domain.ProviderTestInput{
		Origin:        "https://warigoo.example",
		OutboundToken: "too-short",
	}); err == nil {
		t.Fatal("short token must be rejected")
	}

	_, err = service.SaveProvider(ctx, domain.ProviderDraft{
		Provider:      domain.Provider{Code: "warigoo", Name: "WariGoo", PriceStepCents: 10},
		Origin:        "https://warigoo.example",
		Enabled:       true,
		OutboundToken: strings.Repeat("saved-out-", 4),
		CallbackToken: strings.Repeat("saved-cb--", 4),
	}, true)
	if err != nil {
		t.Fatal(err)
	}
	if _, err := service.AssessProvider(ctx, "warigoo", &domain.ProviderTestInput{
		Origin: "https://other.example",
	}); err == nil {
		t.Fatal("changing origin without providing outbound token must be rejected")
	}
	if registry["warigoo"].Verification != nil {
		t.Fatal("failed draft check must not persist verification")
	}
}

func TestAssessConnectionDraftTestsWithoutPersisting(t *testing.T) {
	ctx := context.Background()
	keys, err := secretbox.New(1, map[int][]byte{1: bytes.Repeat([]byte{1}, 32)})
	if err != nil {
		t.Fatal(err)
	}
	const origin = "https://warigoo.example"
	const id = "00000000-0000-0000-0000-000000000001"
	const remote = "00000000-0000-0000-0000-000000000002"
	fudiaToken := strings.Repeat("fudia-token-", 3)
	fudiaDigest := sha256.Sum256([]byte(fudiaToken))
	repo := &credentialRepository{link: domain.Connection{ID: id, Provider: "warigoo", RemoteID: remote}}
	repo.stored.OrderDigest = fudiaDigest[:]
	registry := testProviderRegistry{}
	var seenPath, seenToken string
	caps := domain.Capabilities{Version: "1.0.0", Operations: []string{"connections.confirm", "catalog.publish"}, ConnectionID: remote}
	service := New(repo, nil, registry, keys, func(path, token string) Provider {
		seenPath, seenToken = path, token
		return probeProvider{probeResponse: probeResponse{status: 200, body: caps}}
	}, false)

	savedProviderToken := strings.Repeat("provider-out-", 3)
	_, err = service.SaveProvider(ctx, domain.ProviderDraft{
		Provider:      domain.Provider{Code: "warigoo", Name: "WariGoo", PriceStepCents: 10},
		Origin:        origin,
		Enabled:       true,
		OutboundToken: savedProviderToken,
		CallbackToken: strings.Repeat("provider-cb--", 3),
	}, true)
	if err != nil {
		t.Fatal(err)
	}

	draftToken := strings.Repeat("local-draft-", 3)
	result, err := service.AssessConnection(ctx, requestscope.Scope{}, id, &domain.ConnectionTestInput{
		BasePath: origin + "/pos/v2/",
		Token:    " " + draftToken + " ",
	})
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if result.Level != "declared" || result.Code != "ok" {
		t.Fatalf("unexpected verification: %+v", result)
	}
	if seenPath != origin+"/pos/v2" || seenToken != draftToken {
		t.Fatalf("unexpected probe destination: path=%q token=%q", seenPath, seenToken)
	}
	if repo.stored.BasePath != "" || repo.stored.KeyVersion != nil {
		t.Fatal("draft test must not overwrite stored connection credentials")
	}

	// Updating only basePath on the same registered origin reuses stored outbound token safely.
	result, err = service.AssessConnection(ctx, requestscope.Scope{}, id, &domain.ConnectionTestInput{
		BasePath: origin + "/pos/v3",
	})
	if err != nil || result.Code != "ok" || seenPath != origin+"/pos/v3" || seenToken != savedProviderToken {
		t.Fatalf("path-only draft test failed: err=%v path=%q token=%q", err, seenPath, seenToken)
	}

	// Rejects off-origin basePath and Fudia order token reuse.
	if _, err := service.AssessConnection(ctx, requestscope.Scope{}, id, &domain.ConnectionTestInput{
		BasePath: "https://evil.example/pos/v2",
		Token:    draftToken,
	}); err == nil {
		t.Fatal("off-origin basePath must be rejected")
	}
	if _, err := service.AssessConnection(ctx, requestscope.Scope{}, id, &domain.ConnectionTestInput{
		BasePath: origin + "/pos/v2",
		Token:    fudiaToken,
	}); err == nil {
		t.Fatal("reusing Fudia order token must be rejected")
	}
}
