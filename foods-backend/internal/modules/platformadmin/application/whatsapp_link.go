package application

import (
	"context"
	"errors"
	"github.com/foods-platform/foods-backend/internal/modules/platformadmin/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"regexp"
	"strings"
	"time"
)

type WhatsAppLinkRepository interface {
	OwnWhatsAppLink(context.Context, string, domain.WhatsAppConnection) (domain.WhatsAppConnection, error)
	WhatsAppLink(context.Context, string, string) (domain.WhatsAppConnection, error)
	RecordWhatsAppConnection(context.Context, domain.WhatsAppConnection) error
}

var linkRefPattern = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func (a *Platform) WithWhatsAppLinks(repo WhatsAppLinkRepository) *Platform { a.links = repo; return a }
func (a *Platform) WhatsAppLink(ctx context.Context, ref string) (domain.WhatsAppConnection, error) {
	if a.links == nil {
		return domain.WhatsAppConnection{}, platformFailure(apperror.Unavailable, "live_link_unavailable", "La vinculación en vivo no está configurada.")
	}
	s, ok := requestscope.From(ctx)
	if !ok || s.UserID == "" || !linkRefPattern.MatchString(ref) {
		return domain.WhatsAppConnection{}, platformFailure(apperror.NotFound, "link_not_found", "La vinculación no está disponible.")
	}
	out, err := a.links.WhatsAppLink(ctx, s.UserID, ref)
	if errors.Is(err, ErrNotFound) {
		return out, platformFailure(apperror.NotFound, "link_not_found", "La vinculación venció o no pertenece a tu sesión.")
	}
	if err != nil {
		return out, platformFailure(apperror.Unavailable, "live_link_unavailable", "No pudimos consultar la vinculación.")
	}
	return out, nil
}

// RecordWhatsAppConnection receives only authenticated service callbacks. It
// never starts a pairing or makes an external request while publishing a DTO.
func (a *Platform) RecordWhatsAppConnection(ctx context.Context, in domain.WhatsAppConnection) error {
	if a.links == nil {
		return platformFailure(apperror.Unavailable, "live_link_unavailable", "La vinculación en vivo no está configurada.")
	}
	if !linkRefPattern.MatchString(in.SessionRef) || len(in.CountryCode) != 2 || in.CountryCode != strings.ToUpper(in.CountryCode) || in.Provider != domain.Whatsmeow || in.Revision <= 0 || len(in.QRCode) > 4096 || len(in.PhoneNumber) > 20 {
		return platformFailure(apperror.Invalid, "invalid_link_event", "El evento de vinculación no es válido.")
	}
	switch in.State {
	case "pairing", "connected", "disconnected", "unlinked", "connecting":
	default:
		return platformFailure(apperror.Invalid, "invalid_link_event", "El estado no es válido.")
	}
	if in.ExpiresAt != "" {
		if _, err := time.Parse(time.RFC3339, in.ExpiresAt); err != nil {
			return platformFailure(apperror.Invalid, "invalid_link_event", "La vigencia no es válida.")
		}
	}
	in.ProviderKey = ""
	if in.State != "pairing" {
		in.QRCode = ""
		in.ExpiresAt = ""
	}
	return a.links.RecordWhatsAppConnection(ctx, in)
}
