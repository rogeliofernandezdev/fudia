package application

import (
	"bytes"
	"context"
	"crypto/sha256"
	"errors"
	"regexp"
	"slices"
	"strings"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

var compatibleVersion = regexp.MustCompile(`^1\.[0-9]+\.[0-9]+$`)
var externalReference = regexp.MustCompile(`^[A-Za-z0-9][A-Za-z0-9._:-]{0,127}$`)

func validOptionalReference(value string) bool {
	return value == "" || externalReference.MatchString(value)
}

type capabilityReader interface {
	Capabilities(context.Context, string) (domain.Capabilities, int, error)
}

func assess(ctx context.Context, client capabilityReader, connection string) domain.Verification {
	result := domain.Verification{Level: "unreachable", Code: "network", CheckedAt: time.Now().UTC()}
	caps, status, err := client.Capabilities(ctx, connection)
	result.HTTPStatus = status
	if status == 0 {
		return result
	}
	result.Level, result.Code = "reachable", "http_rejected"
	if status != 200 {
		return result
	}
	result.Code = "invalid_response"
	if err != nil || len(caps.Version) > 20 || len(caps.Operations) > 50 {
		return result
	}
	for _, operation := range caps.Operations {
		if !externalReference.MatchString(operation) {
			return result
		}
	}
	if connection != "" && !strings.EqualFold(caps.ConnectionID, connection) {
		result.Code = "connection_unconfirmed"
		return result
	}
	if !compatibleVersion.MatchString(caps.Version) {
		result.Code = "version_unsupported"
		return result
	}
	for _, required := range []string{domain.CapabilityPairing, domain.CapabilityPublication} {
		if !slices.Contains(caps.Operations, required) {
			result.Code = "capability_missing"
			return result
		}
	}
	result.Level, result.Code, result.Contract = "declared", "ok", &caps
	return result
}

func (s *Service) AssessProviderDraft(ctx context.Context, input domain.ProviderTestInput) (domain.Verification, error) {
	origin, ok := normalizeProviderOrigin(input.Origin)
	if !ok {
		return domain.Verification{}, apperror.New(apperror.Invalid, "invalid_delivery_provider", "Ingresa una dirección HTTPS válida para probar la conexión.")
	}
	token := strings.TrimSpace(input.OutboundToken)
	if !validToken(token) {
		return domain.Verification{}, apperror.New(apperror.Invalid, "invalid_delivery_credentials", "Ingresa una credencial para enviar de al menos 32 caracteres, sin espacios.")
	}
	client, ok := s.client(origin+domain.DefaultProviderAPIPath, token).(capabilityReader)
	if !ok {
		return domain.Verification{}, disabled()
	}
	return assess(ctx, client, ""), nil
}

func (s *Service) AssessProvider(ctx context.Context, code string, draft *domain.ProviderTestInput) (domain.Verification, error) {
	var draftOrigin, draftToken string
	if draft != nil {
		draftOrigin = strings.TrimSpace(draft.Origin)
		draftToken = strings.TrimSpace(draft.OutboundToken)
	}
	if draftOrigin != "" && draftToken != "" {
		return s.AssessProviderDraft(ctx, domain.ProviderTestInput{Origin: draftOrigin, OutboundToken: draftToken})
	}
	config, auth, err := s.providerCredentials(ctx, code, false)
	if err != nil {
		return domain.Verification{}, err
	}
	if draftOrigin != "" || draftToken != "" {
		origin := config.Origin
		if draftOrigin != "" {
			var ok bool
			origin, ok = normalizeProviderOrigin(draftOrigin)
			if !ok {
				return domain.Verification{}, apperror.New(apperror.Invalid, "invalid_delivery_provider", "Ingresa una dirección HTTPS válida para probar la conexión.")
			}
		}
		if origin != config.Origin {
			return domain.Verification{}, apperror.New(apperror.Invalid, "invalid_delivery_credentials", "Ingresa la credencial para enviar si cambias la dirección HTTPS.")
		}
		token := auth.Outbound
		if draftToken != "" {
			if !validToken(draftToken) {
				return domain.Verification{}, apperror.New(apperror.Invalid, "invalid_delivery_credentials", "Ingresa una credencial para enviar de al menos 32 caracteres, sin espacios.")
			}
			token = draftToken
		}
		client, ok := s.client(origin+domain.DefaultProviderAPIPath, token).(capabilityReader)
		if !ok {
			return domain.Verification{}, disabled()
		}
		return assess(ctx, client, ""), nil
	}
	client, ok := s.client(auth.BasePath, auth.Outbound).(capabilityReader)
	if !ok {
		return domain.Verification{}, disabled()
	}
	result := assess(ctx, client, "")
	err = s.registry.SaveProviderVerification(ctx, config.Code, config.Revision, result)
	return result, verificationError(err)
}

func (s *Service) AssessConnection(ctx context.Context, scope requestscope.Scope, id string, draft *domain.ConnectionTestInput) (domain.Verification, error) {
	link, err := s.scopedConnection(ctx, scope, id)
	if err != nil {
		return domain.Verification{}, err
	}
	config, auth, err := s.providerCredentials(ctx, link.Provider, false)
	if err != nil {
		return domain.Verification{}, err
	}
	var draftPath, draftToken string
	if draft != nil {
		draftPath = strings.TrimSpace(draft.BasePath)
		draftToken = strings.TrimSpace(draft.Token)
	}
	if draftPath != "" || draftToken != "" {
		if draftPath == "" || draftToken == "" {
			auth, _, err = s.connectionCredentials(ctx, link.ID, config, auth)
			if err != nil {
				return domain.Verification{}, err
			}
		}
		if draftPath != "" {
			basePath, err := s.normalizeConnectionBasePath(draftPath, config)
			if err != nil {
				return domain.Verification{}, err
			}
			auth.BasePath = basePath
		}
		if draftToken != "" {
			if !validToken(draftToken) {
				return domain.Verification{}, apperror.New(apperror.Invalid, "invalid_delivery_credentials", "Ingresa un token válido de al menos 32 caracteres, sin espacios.")
			}
			if draftToken == auth.Callback {
				return domain.Verification{}, apperror.New(apperror.Invalid, "invalid_delivery_credentials", "Usa el token entregado por el proveedor.")
			}
			current, err := s.repo.ConnectionCredential(ctx, link.ID, link.Provider)
			if err != nil {
				return domain.Verification{}, connectionError(err)
			}
			digest := sha256.Sum256([]byte(draftToken))
			if bytes.Equal(current.OrderDigest, digest[:]) {
				return domain.Verification{}, apperror.New(apperror.Invalid, "invalid_delivery_credentials", "El token del proveedor debe ser distinto del token de Fudia.")
			}
			auth.Outbound = draftToken
		}
		client, ok := s.client(auth.BasePath, auth.Outbound).(capabilityReader)
		if !ok {
			return domain.Verification{}, disabled()
		}
		return assess(ctx, client, link.RemoteID), nil
	}
	auth, rev, err := s.connectionCredentials(ctx, link.ID, config, auth)
	if err != nil {
		return domain.Verification{}, err
	}
	client, ok := s.client(auth.BasePath, auth.Outbound).(capabilityReader)
	if !ok {
		return domain.Verification{}, disabled()
	}
	result := assess(ctx, client, link.RemoteID)
	err = s.repo.SaveConnectionVerification(ctx, scope, link.ID, config.Revision, rev, result)
	return result, verificationError(err)
}

func (s *Service) SetConnectionSettings(ctx context.Context, scope requestscope.Scope, id string, active, stock *bool) (domain.Connection, error) {
	if _, err := s.scopedConnection(ctx, scope, id); err != nil {
		return domain.Connection{}, err
	}
	if stock != nil && *stock && !s.queued {
		return domain.Connection{}, apperror.New(apperror.Conflict, "delivery_stock_queue_required", "Habilita la cola de inventario para activar la sincronización.")
	}
	result, err := s.repo.SetConnectionSettings(ctx, scope, id, active, stock)
	if errors.Is(err, domain.ErrStockUnsupported) {
		return result, apperror.New(apperror.Conflict, "delivery_stock_unsupported", "Primero verifica que el proveedor admita sincronizar stock.")
	}
	return result, connectionError(err)
}

func (s *Service) scopedConnection(ctx context.Context, scope requestscope.Scope, id string) (domain.Connection, error) {
	if !idPattern.MatchString(id) {
		return domain.Connection{}, apperror.New(apperror.Invalid, "invalid_delivery_connection", "Selecciona una conexión válida.")
	}
	link, err := s.repo.Connection(ctx, scope, id)
	return link, connectionError(err)
}

func connectionError(err error) error {
	if errors.Is(err, domain.ErrNotFound) {
		return apperror.New(apperror.NotFound, "delivery_connection_not_found", "La conexión no está disponible en este local.")
	}
	return err
}

func verificationError(err error) error {
	if errors.Is(err, domain.ErrNotFound) {
		return apperror.New(apperror.Conflict, "delivery_verification_expired", "La configuración cambió durante la prueba. Vuelve a probar la conexión.")
	}
	return err
}
