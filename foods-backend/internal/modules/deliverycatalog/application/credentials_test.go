package application

import (
	"bytes"
	"context"
	"crypto/sha256"
	"strings"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/secretbox"
)

type credentialRepository struct {
	Repository
	IncomingRepository
	link   domain.Connection
	stored domain.ConnectionCredential
}

func (r *credentialRepository) AuthenticateOrderConnection(_ context.Context, provider, remote string, digest []byte) (string, error) {
	if provider != r.link.Provider || remote != r.link.RemoteID || !bytes.Equal(digest, r.stored.OrderDigest) {
		return "", domain.ErrNotFound
	}
	return r.link.ID, nil
}

func (r *credentialRepository) Connection(context.Context, requestscope.Scope, string) (domain.Connection, error) {
	return r.link, nil
}

func (r *credentialRepository) ConnectionCredential(context.Context, string, string) (domain.ConnectionCredential, error) {
	return r.stored, nil
}

func (r *credentialRepository) SetOutboundCredential(_ context.Context, _ requestscope.Scope, _ string, stored domain.ConnectionCredential) error {
	stored.OrderDigest = r.stored.OrderDigest
	r.stored = stored
	return nil
}

func (r *credentialRepository) EligibleCompany(context.Context, requestscope.Scope, string) (bool, error) {
	return true, nil
}

func (r *credentialRepository) SaveConnection(_ context.Context, _ requestscope.Scope, link domain.Connection, build func(string) (domain.ConnectionCredential, error)) (domain.Connection, error) {
	link.ID = r.link.ID
	if build != nil {
		credential, err := build(link.ID)
		if err != nil {
			return domain.Connection{}, err
		}
		r.stored = credential
		link.BasePath, link.OutboundConfigured = credential.BasePath, true
	}
	r.link = link
	return link, nil
}

type pairingProvider struct{}

func TestLocalWarigooPathRequiresExplicitConfiguration(t *testing.T) {
	const local = "http://127.0.0.1:8082/api/v1/integrations/fudia"
	provider := domain.ProviderConfig{Provider: domain.Provider{Code: "warigoo"}, Origin: "https://warigoo.example"}
	service := &Service{}
	if _, err := service.normalizeConnectionBasePath(local, provider); err == nil {
		t.Fatal("loopback must be disabled unless explicitly configured")
	}
	service.WithLocalWarigooBasePath(local)
	if path, err := service.normalizeConnectionBasePath(local, provider); err != nil || path != local {
		t.Fatalf("configured WariGoo loopback path rejected: %v", err)
	}
	if _, err := service.normalizeConnectionBasePath("http://127.0.0.1:8083/api/v1/integrations/fudia", provider); err == nil {
		t.Fatal("different loopback port must be rejected")
	}
	provider.Code = "other"
	if _, err := service.normalizeConnectionBasePath(local, provider); err == nil {
		t.Fatal("loopback must be restricted to WariGoo")
	}
}

func (pairingProvider) Connect(context.Context, string, string) (string, string, error) {
	return "00000000-0000-0000-0000-000000000003", "Negocio de prueba", nil
}

func (pairingProvider) Publish(context.Context, domain.Publication) (bool, error) {
	return false, nil
}

func TestPairingUsesAndStoresTheProvidedPathAndToken(t *testing.T) {
	ctx := context.Background()
	keys, err := secretbox.New(1, map[int][]byte{1: bytes.Repeat([]byte{1}, 32)})
	if err != nil {
		t.Fatal(err)
	}
	const origin = "https://delivery.example"
	const basePath = origin + "/pos/v2"
	const companyID = "00000000-0000-0000-0000-000000000001"
	const connectionID = "00000000-0000-0000-0000-000000000002"
	repo := &credentialRepository{link: domain.Connection{ID: connectionID}}
	var receivedPath, receivedToken string
	var requests int
	service := New(repo, nil, testProviderRegistry{}, keys, func(path, token string) Provider {
		receivedPath, receivedToken = path, token
		requests++
		return pairingProvider{}
	}, false)
	_, err = service.SaveProvider(ctx, domain.ProviderDraft{
		Provider: domain.Provider{Code: "provider", Name: "Provider", PriceStepCents: 1},
		Origin:   origin, Enabled: true,
		OutboundToken: strings.Repeat("provider-token-", 3),
		CallbackToken: strings.Repeat("callback-token-", 3),
	}, true)
	if err != nil {
		t.Fatal(err)
	}
	token := strings.Repeat("local-token-", 3)
	link, err := service.Connect(ctx, requestscope.Scope{}, companyID, "provider", "pairing-code", basePath, token)
	if err != nil {
		t.Fatal(err)
	}
	if !link.OutboundConfigured || link.BasePath != basePath || receivedPath != basePath || receivedToken != token {
		t.Fatal("pairing did not select the local provider credentials")
	}
	config, auth, err := service.providerCredentials(ctx, "provider", true)
	if err != nil {
		t.Fatal(err)
	}
	resolved, _, err := service.connectionCredentials(ctx, link.ID, config, auth)
	if err != nil || resolved.BasePath != basePath || resolved.Outbound != token {
		t.Fatal("pairing did not retain the local provider credentials")
	}
	if _, err := service.Connect(ctx, requestscope.Scope{}, companyID, "provider", "pairing-code", "https://other.example/pos", token); err == nil || requests != 1 {
		t.Fatal("pairing must reject paths outside the registered provider before making a request")
	}
}

func TestConnectionPathAndTokenStayScopedToRegisteredProvider(t *testing.T) {
	keys, err := secretbox.New(1, map[int][]byte{1: bytes.Repeat([]byte{1}, 32)})
	if err != nil {
		t.Fatal(err)
	}
	ctx := context.Background()
	const origin = "https://delivery.example"
	const id = "00000000-0000-0000-0000-000000000001"
	const remote = "00000000-0000-0000-0000-000000000002"
	repo := &credentialRepository{link: domain.Connection{ID: id, Provider: "provider", RemoteID: remote}}
	fudiaToken := strings.Repeat("fudia-token-", 3)
	fudiaDigest := sha256.Sum256([]byte(fudiaToken))
	repo.stored.OrderDigest = fudiaDigest[:]
	service := New(repo, nil, testProviderRegistry{}, keys, nil, false).WithIncoming(repo, nil)
	providerToken := strings.Repeat("provider-token-", 3)
	_, err = service.SaveProvider(ctx, domain.ProviderDraft{
		Provider: domain.Provider{Code: "provider", Name: "Provider", PriceStepCents: 1},
		Origin:   origin, Enabled: true, OutboundToken: providerToken,
		CallbackToken: strings.Repeat("callback-token-", 3),
	}, true)
	if err != nil {
		t.Fatal(err)
	}
	config, auth, err := service.providerCredentials(ctx, "provider", true)
	if err != nil || auth.BasePath != origin+domain.DefaultProviderAPIPath {
		t.Fatal("expected the existing provider base path")
	}

	path := origin + "/pos/v2/"
	token := strings.Repeat("local-token-", 3)
	if err = service.SetOutboundCredential(ctx, requestscope.Scope{}, id, domain.OutboundCredentialInput{
		BasePath: &path, Token: token,
	}); err != nil {
		t.Fatal(err)
	}
	if repo.stored.BasePath != origin+"/pos/v2" || !bytes.Equal(repo.stored.OrderDigest, fudiaDigest[:]) ||
		bytes.Contains(repo.stored.Sealed, []byte(token)) {
		t.Fatal("the local path and token were not stored securely")
	}
	localAuth, _, err := service.connectionCredentials(ctx, id, config, auth)
	if err != nil || localAuth.BasePath != repo.stored.BasePath || localAuth.Outbound != token {
		t.Fatal("the provider requests must use the configured local credentials")
	}
	if err := service.CheckConnectionCallback(ctx, "provider", remote, "Bearer "+fudiaToken); err != nil {
		t.Fatal("the local Fudia token must authorize callbacks for its own connection")
	}
	if err := service.CheckConnectionCallback(ctx, "provider", id, "Bearer "+fudiaToken); err == nil {
		t.Fatal("the Fudia token must not authorize callbacks for another connection")
	}
	if err := service.CheckConnectionCallback(ctx, "provider", remote, "Bearer "+token); err == nil {
		t.Fatal("the provider token must not authorize Fudia callbacks")
	}
	for _, invalid := range []string{
		"https://other.example/pos/v2",
		"https://delivery.example:8443/pos/v2",
		"http://delivery.example/pos/v2",
		origin + "/pos/v2?token=secret",
		"https://user:password@delivery.example/pos/v2",
	} {
		if err = service.SetOutboundCredential(ctx, requestscope.Scope{}, id, domain.OutboundCredentialInput{
			BasePath: &invalid, Token: token,
		}); err == nil {
			t.Fatal("accepted an invalid base path")
		}
	}
	if err = service.SetOutboundCredential(ctx, requestscope.Scope{}, id, domain.OutboundCredentialInput{
		BasePath: &path, Token: fudiaToken,
	}); err == nil {
		t.Fatal("the Fudia token must not be reused as the provider token")
	}
	config.Origin = "https://new-provider.example"
	if _, _, err = service.connectionCredentials(ctx, id, config, auth); err == nil {
		t.Fatal("a saved path must be revalidated if the provider origin changes")
	}
}
