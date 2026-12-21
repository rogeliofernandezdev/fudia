package application

import (
	"context"
	"crypto/sha256"
	"crypto/subtle"
	"encoding/json"
	"errors"
	"net/url"
	"strings"
	"unicode/utf8"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

type ProviderRegistry interface {
	Providers(context.Context) ([]domain.ProviderConfig, error)
	Provider(context.Context, string) (domain.ProviderConfig, error)
	SaveProvider(context.Context, domain.ProviderConfig, bool) (domain.ProviderConfig, error)
	SaveProviderVerification(context.Context, string, int64, domain.Verification) error
}

type credentials struct {
	Outbound string
	Callback string
	BasePath string `json:"-"`
}

func (s *Service) Providers(ctx context.Context) ([]domain.ProviderConfig, error) {
	return s.registry.Providers(ctx)
}

func normalizeProviderOrigin(raw string) (string, bool) {
	origin, err := url.Parse(strings.TrimSpace(raw))
	if err != nil || origin.Scheme != "https" || origin.Hostname() == "" || origin.User != nil ||
		origin.ForceQuery || origin.RawQuery != "" || origin.Fragment != "" || (origin.Path != "" && origin.Path != "/") {
		return "", false
	}
	return strings.TrimSuffix(origin.String(), "/"), true
}

func (s *Service) SaveProvider(ctx context.Context, input domain.ProviderDraft, create bool) (domain.ProviderConfig, error) {
	input.Name = strings.TrimSpace(input.Name)
	origin, ok := normalizeProviderOrigin(input.Origin)
	if !ok || !domain.ValidProvider(input.Code) || utf8.RuneCountInString(input.Name) < 2 || utf8.RuneCountInString(input.Name) > 120 ||
		input.PriceStepCents < 1 || input.PriceStepCents > 100 {
		return domain.ProviderConfig{}, apperror.New(apperror.Invalid, "invalid_delivery_provider", "Revisa el nombre, la dirección HTTPS y el incremento de precio.")
	}
	out := domain.ProviderConfig{Provider: input.Provider, Origin: origin, Enabled: input.Enabled}
	auth := credentials{Outbound: strings.TrimSpace(input.OutboundToken), Callback: strings.TrimSpace(input.CallbackToken)}
	if create || auth.Outbound != "" || auth.Callback != "" {
		if !validToken(auth.Outbound) || !validToken(auth.Callback) || auth.Outbound == auth.Callback {
			return out, apperror.New(apperror.Invalid, "invalid_delivery_credentials", "Ingresa dos credenciales distintas de al menos 32 caracteres, sin espacios.")
		}
		raw, err := json.Marshal(auth)
		if err != nil {
			return out, err
		}
		out.KeyVersion, out.Nonce, out.Sealed, err = s.keys.Seal(raw, providerAAD(out.Code, out.Origin))
		if err != nil {
			return out, apperror.New(apperror.Unavailable, "delivery_credentials_unavailable", "Falta habilitar el almacenamiento seguro de credenciales de delivery.")
		}
	}
	if out.Enabled && s.keys == nil {
		return out, apperror.New(apperror.Unavailable, "delivery_credentials_unavailable", "Falta habilitar el almacenamiento seguro de credenciales de delivery.")
	}
	out, err := s.registry.SaveProvider(ctx, out, create)
	if errors.Is(err, domain.ErrLinkConflict) {
		return out, apperror.New(apperror.Conflict, "delivery_provider_exists", "Ya existe un proveedor con ese identificador.")
	}
	if errors.Is(err, domain.ErrNotFound) {
		return out, apperror.New(apperror.Conflict, "delivery_provider_update_conflict", "Verifica que el proveedor exista e ingresa ambas credenciales si cambias la dirección.")
	}
	return out, err
}

func validToken(raw string) bool {
	if len(raw) < 32 || len(raw) > 512 {
		return false
	}
	for _, c := range raw {
		if c <= ' ' || c >= 127 {
			return false
		}
	}
	return true
}

func providerAAD(code, origin string) []byte {
	return []byte("delivery-catalog/provider/" + code + "/" + origin)
}

func (s *Service) activeProvider(ctx context.Context, code string) (domain.ProviderConfig, credentials, error) {
	return s.providerCredentials(ctx, code, true)
}

func (s *Service) providerCredentials(ctx context.Context, code string, requireActive bool) (domain.ProviderConfig, credentials, error) {
	if !domain.ValidProvider(code) {
		return domain.ProviderConfig{}, credentials{}, disabled()
	}
	config, err := s.registry.Provider(ctx, code)
	if errors.Is(err, domain.ErrNotFound) {
		return config, credentials{}, disabled()
	}
	if err != nil {
		return config, credentials{}, err
	}
	if (requireActive && !config.Enabled) || s.keys == nil {
		return config, credentials{}, disabled()
	}
	raw, err := s.keys.Open(config.KeyVersion, config.Nonce, config.Sealed, providerAAD(code, config.Origin))
	if err != nil {
		return config, credentials{}, disabled()
	}
	var auth credentials
	if err := json.Unmarshal(raw, &auth); err != nil {
		return config, credentials{}, disabled()
	}
	auth.BasePath = config.Origin + domain.DefaultProviderAPIPath
	return config, auth, nil
}

func (s *Service) CheckCallback(ctx context.Context, code, authorization string) error {
	_, auth, err := s.activeProvider(ctx, code)
	if err != nil {
		return err
	}
	expected := sha256.Sum256([]byte("Bearer " + auth.Callback))
	received := sha256.Sum256([]byte(authorization))
	if subtle.ConstantTimeCompare(expected[:], received[:]) != 1 {
		return apperror.New(apperror.Unauthenticated, "invalid_delivery_credentials", "Identidad de integración inválida.")
	}
	return nil
}

// Local credentials authorize only the connection identified in the request.
// Provider-wide callback credentials remain valid for existing integrations.
func (s *Service) CheckConnectionCallback(ctx context.Context, code, remote, authorization string) error {
	err := s.CheckCallback(ctx, code, authorization)
	if err == nil || remote == "" || s.incoming == nil {
		return err
	}
	_, _, err = s.orderConnection(ctx, code, remote, authorization)
	return err
}
