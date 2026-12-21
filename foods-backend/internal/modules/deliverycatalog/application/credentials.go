package application

import (
	"bytes"
	"context"
	"crypto/sha256"
	"net/url"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

func outboundAAD(config domain.ProviderConfig, id, basePath string) []byte {
	if basePath != "" {
		return []byte("delivery-connection/" + config.Code + "/" + id + "/base/" + basePath)
	}
	return []byte("delivery-connection/" + config.Code + "/" + id + "/" + config.Origin)
}

func normalizeBasePath(raw, origin string) (string, error) {
	raw = strings.TrimSpace(raw)
	base, err := url.Parse(raw)
	provider, providerErr := url.Parse(origin)
	if err != nil || len(raw) > 2048 || base.Scheme != "https" || base.Hostname() == "" ||
		base.User != nil || base.ForceQuery || base.RawQuery != "" || base.Fragment != "" ||
		strings.ContainsAny(raw, "\\\t\r\n ") {
		return "", apperror.New(apperror.Invalid, "invalid_delivery_base_path", "Ingresa un path principal HTTPS válido, sin parámetros ni credenciales.")
	}
	if providerErr != nil || !strings.EqualFold(base.Hostname(), provider.Hostname()) ||
		normalizedHTTPSPort(base) != normalizedHTTPSPort(provider) {
		return "", apperror.New(apperror.Invalid, "invalid_delivery_base_path", "El path principal debe pertenecer al origen HTTPS del proveedor registrado en Plataforma.")
	}
	return strings.TrimRight(base.String(), "/"), nil
}

func (s *Service) normalizeConnectionBasePath(raw string, config domain.ProviderConfig) (string, error) {
	if config.Code == "warigoo" && s.localWarigooBasePath != "" && domain.LocalWarigooBasePath(raw) == s.localWarigooBasePath {
		return s.localWarigooBasePath, nil
	}
	return normalizeBasePath(raw, config.Origin)
}

func normalizedHTTPSPort(address *url.URL) string {
	if port := address.Port(); port != "" {
		return port
	}
	return "443"
}

func (s *Service) sealOutboundCredential(config domain.ProviderConfig, id, basePath, token string) (domain.ConnectionCredential, error) {
	v, nonce, sealed, err := s.keys.Seal([]byte(token), outboundAAD(config, id, basePath))
	if err != nil {
		return domain.ConnectionCredential{}, disabled()
	}
	digest := sha256.Sum256([]byte(token))
	return domain.ConnectionCredential{BasePath: basePath, KeyVersion: &v, Nonce: nonce, Sealed: sealed, TokenDigest: digest[:]}, nil
}

func (s *Service) connectionCredentials(ctx context.Context, id string, config domain.ProviderConfig, auth credentials) (credentials, int64, error) {
	stored, err := s.repo.ConnectionCredential(ctx, id, config.Code)
	if err != nil {
		return auth, 0, connectionError(err)
	}
	if stored.KeyVersion == nil {
		return auth, stored.Revision, nil
	}
	raw, err := s.keys.Open(*stored.KeyVersion, stored.Nonce, stored.Sealed, outboundAAD(config, id, stored.BasePath))
	if err != nil {
		return credentials{}, 0, apperror.New(apperror.Conflict, "delivery_connection_credentials_invalid", "Actualiza la credencial de esta conexión.")
	}
	auth.Outbound = string(raw)
	if stored.BasePath != "" {
		auth.BasePath, err = s.normalizeConnectionBasePath(stored.BasePath, config)
		if err != nil {
			return credentials{}, 0, err
		}
	}
	return auth, stored.Revision, nil
}

func (s *Service) SetOutboundCredential(ctx context.Context, scope requestscope.Scope, id string, in domain.OutboundCredentialInput) error {
	in.Token = strings.TrimSpace(in.Token)
	if in.UseProviderDefault && (in.Token != "" || in.BasePath != nil) || !in.UseProviderDefault && !validToken(in.Token) {
		return apperror.New(apperror.Invalid, "invalid_delivery_credentials", "Indica una credencial válida o selecciona la configuración del proveedor.")
	}
	link, err := s.scopedConnection(ctx, scope, id)
	if err != nil {
		return err
	}
	config, auth, err := s.providerCredentials(ctx, link.Provider, false)
	if err != nil {
		return err
	}
	var stored domain.ConnectionCredential
	if in.BasePath != nil {
		stored.BasePath, err = s.normalizeConnectionBasePath(*in.BasePath, config)
		if err != nil {
			return err
		}
	}
	if !in.UseProviderDefault {
		if in.Token == auth.Callback {
			return apperror.New(apperror.Invalid, "invalid_delivery_credentials", "Usa el token entregado por el proveedor.")
		}
		current, err := s.repo.ConnectionCredential(ctx, id, link.Provider)
		if err != nil {
			return connectionError(err)
		}
		digest := sha256.Sum256([]byte(in.Token))
		if bytes.Equal(current.OrderDigest, digest[:]) {
			return apperror.New(apperror.Invalid, "invalid_delivery_credentials", "El token del proveedor debe ser distinto del token de Fudia.")
		}
		stored, err = s.sealOutboundCredential(config, id, stored.BasePath, in.Token)
		if err != nil {
			return err
		}
	}
	return connectionError(s.repo.SetOutboundCredential(ctx, scope, id, stored))
}
