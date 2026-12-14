package application

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/contracts"
	"strings"
)

// A directory entry has no attendance terms, schedule, wage or user requirement.
// Existing attendance terms are retained when identity fields are edited.
func (a *Service) SavePersonInTx(ctx context.Context, s Scope, id string, in contracts.BasicPerson) (string, error) {
	if err := a.auth.Authorize(ctx, s, "users.manage"); err != nil {
		return "", err
	}
	in.Name = strings.TrimSpace(in.Name)
	in.Document = strings.ToUpper(strings.TrimSpace(in.Document))
	in.Contact = strings.TrimSpace(in.Contact)
	if len(in.Name) < 2 || len(in.Name) > 160 || len(in.Document) > 32 || len(in.Contact) > 180 {
		return "", invalid("Revisa el nombre, documento opcional y contacto del integrante.")
	}
	repo, ok := a.repo.(interface {
		SavePerson(context.Context, Scope, string, contracts.BasicPerson) (string, error)
	})
	if !ok {
		return "", invalid("No pudimos guardar el integrante.")
	}
	return repo.SavePerson(ctx, s, id, in)
}
