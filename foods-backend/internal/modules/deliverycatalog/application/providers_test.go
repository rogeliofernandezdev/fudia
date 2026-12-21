package application

import (
	"bytes"
	"context"
	"encoding/json"
	"errors"
	"strings"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/secretbox"
)

type testProviderRegistry map[string]domain.ProviderConfig

func (r testProviderRegistry) Providers(context.Context) ([]domain.ProviderConfig, error) {
	var out []domain.ProviderConfig
	for _, provider := range r {
		out = append(out, provider)
	}
	return out, nil
}

func (r testProviderRegistry) Provider(_ context.Context, code string) (domain.ProviderConfig, error) {
	out, ok := r[code]
	if !ok {
		return out, domain.ErrNotFound
	}
	return out, nil
}

func (r testProviderRegistry) SaveProvider(_ context.Context, provider domain.ProviderConfig, _ bool) (domain.ProviderConfig, error) {
	r[provider.Code] = provider
	return provider, nil
}

func (r testProviderRegistry) SaveProviderVerification(_ context.Context, code string, _ int64, result domain.Verification) error {
	provider := r[code]
	provider.Verification = &result
	r[code] = provider
	return nil
}

func TestProviderCredentialsStayScopedToTheirProvider(t *testing.T) {
	keys, err := secretbox.New(1, map[int][]byte{1: bytes.Repeat([]byte{1}, 32)})
	if err != nil {
		t.Fatal(err)
	}
	registry := testProviderRegistry{}
	service := New(nil, nil, registry, keys, nil, false)
	ctx := context.Background()
	register := func(code string, step int) (string, string) {
		t.Helper()
		outbound := strings.Repeat("out-"+code, 8)
		callback := strings.Repeat("cb-"+code, 8)
		input := domain.ProviderDraft{
			Provider: domain.Provider{Code: code, Name: "Delivery " + code, PriceStepCents: step},
			Origin:   "https://" + code + ".example.test", Enabled: true,
			OutboundToken: outbound, CallbackToken: callback,
		}
		config, err := service.SaveProvider(ctx, input, true)
		if err != nil {
			t.Fatal(err)
		}
		payload, err := json.Marshal(config)
		var response map[string]any
		if err != nil || json.Unmarshal(payload, &response) != nil || len(response) != 5 ||
			bytes.Contains(payload, []byte(outbound)) || bytes.Contains(payload, []byte(callback)) ||
			bytes.Contains(config.Sealed, []byte(callback)) {
			t.Fatal("the saved provider exposed credentials")
		}
		return outbound, callback
	}
	outboundA, callbackA := register("first", 10)
	_, callbackB := register("second", 1)
	for _, test := range []struct{ code, token string }{{"first", callbackA}, {"second", callbackB}} {
		if err := service.CheckCallback(ctx, test.code, "Bearer "+test.token); err != nil {
			t.Fatalf("provider %s rejected its own callback: %v", test.code, err)
		}
	}
	for _, test := range []struct{ code, token string }{{"first", callbackB}, {"second", callbackA}, {"first", outboundA}} {
		err := service.CheckCallback(ctx, test.code, "Bearer "+test.token)
		var failure *apperror.Error
		if !errors.As(err, &failure) || failure.Kind != apperror.Unauthenticated {
			t.Fatalf("provider %s must reject a token from another provider or direction: %v", test.code, err)
		}
	}
	disabled := registry["first"]
	disabled.Enabled = false
	registry["first"] = disabled
	if err := service.CheckCallback(ctx, "first", "Bearer "+callbackA); err == nil {
		t.Fatal("a disabled provider accepted a callback")
	}
	if err := service.CheckCallback(ctx, "second", "Bearer "+callbackB); err != nil {
		t.Fatal("disabling the first provider affected the second", err)
	}
}
