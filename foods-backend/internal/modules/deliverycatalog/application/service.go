package application

import (
	"context"
	"errors"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	menu "github.com/foods-platform/foods-backend/internal/modules/menu/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

var idPattern = regexp.MustCompile(`(?i)^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$`)
var codePattern = regexp.MustCompile(`^[A-Za-z0-9_-]{43}$`)
var pricePattern = regexp.MustCompile(`^\d{1,10}(?:\.\d0?)?$`)

type Repository interface {
	Workspace(context.Context, requestscope.Scope, []string) (domain.Workspace, error)
	EligibleCompany(context.Context, requestscope.Scope, string) (bool, error)
	Connection(context.Context, requestscope.Scope, string) (domain.Connection, error)
	SaveConnection(context.Context, requestscope.Scope, domain.Connection) (domain.Connection, error)
	PutPublication(context.Context, requestscope.Scope, domain.Publication) (domain.Publication, error)
	Publication(context.Context, string) (domain.Publication, error)
	Confirm(context.Context, domain.Confirmation) error
	Fail(context.Context, string) error
}

type Catalog interface {
	PublicMenu(context.Context, requestscope.Scope, string, string) ([]menu.PublicMenuItem, error)
}

type Provider interface {
	Enabled() bool
	Connect(context.Context, string, string) (remoteID, businessName string, err error)
	Publish(context.Context, domain.Publication) (permanentFailure bool, err error)
}

type Service struct {
	repo     Repository
	catalog  Catalog
	provider Provider
	queued   bool
}

func New(repo Repository, catalog Catalog, provider Provider, queued bool) *Service {
	return &Service{repo: repo, catalog: catalog, provider: provider, queued: queued}
}

func disabled() error {
	return apperror.New(apperror.Unavailable, "delivery_integration_disabled", "La conexión con WariGoo todavía no está disponible.")
}

func (s *Service) Workspace(ctx context.Context, scope requestscope.Scope, productIDs []string) (domain.Workspace, error) {
	if len(productIDs) > 100 {
		return domain.Workspace{}, apperror.New(apperror.Invalid, "too_many_products", "Consulta hasta 100 platos a la vez.")
	}
	for _, id := range productIDs {
		if !idPattern.MatchString(id) {
			return domain.Workspace{}, apperror.New(apperror.Invalid, "invalid_product", "Selecciona un plato válido.")
		}
	}
	if !s.provider.Enabled() {
		return domain.Workspace{Connections: []domain.Connection{}, Publications: []domain.Publication{}}, nil
	}
	data, err := s.repo.Workspace(ctx, scope, productIDs)
	data.Enabled = true
	return data, err
}

func (s *Service) Connect(ctx context.Context, scope requestscope.Scope, companyID, code string) (domain.Connection, error) {
	if !s.provider.Enabled() {
		return domain.Connection{}, disabled()
	}
	if !idPattern.MatchString(companyID) || !codePattern.MatchString(code) {
		return domain.Connection{}, apperror.New(apperror.Invalid, "invalid_delivery_pairing", "Revisa el código de vinculación de WariGoo.")
	}
	valid, err := s.repo.EligibleCompany(ctx, scope, companyID)
	if err != nil {
		return domain.Connection{}, err
	}
	if !valid {
		return domain.Connection{}, apperror.New(apperror.NotFound, "delivery_company_not_found", "Selecciona una empresa de delivery activa.")
	}
	remoteID, business, err := s.provider.Connect(ctx, code, scope.LocationID)
	if err != nil {
		return domain.Connection{}, err
	}
	if !idPattern.MatchString(remoteID) || strings.TrimSpace(business) == "" {
		return domain.Connection{}, apperror.New(apperror.Unavailable, "invalid_delivery_response", "La respuesta de WariGoo no se pudo verificar.")
	}
	link, err := s.repo.SaveConnection(ctx, scope, domain.Connection{CompanyID: companyID, Provider: domain.Warigoo, RemoteID: remoteID, BusinessName: business})
	if errors.Is(err, domain.ErrLinkConflict) {
		return link, apperror.New(apperror.Conflict, "delivery_connection_conflict", "Este local ya está vinculado a otro negocio o empresa externa.")
	}
	return link, err
}

func (s *Service) Publish(ctx context.Context, scope requestscope.Scope, connectionID, productID, price string) (domain.Publication, error) {
	if !s.provider.Enabled() {
		return domain.Publication{}, disabled()
	}
	if !idPattern.MatchString(connectionID) || !idPattern.MatchString(productID) || !pricePattern.MatchString(price) {
		return domain.Publication{}, apperror.New(apperror.Invalid, "invalid_delivery_publication", "Indica el plato y su precio WariGoo en múltiplos de S/ 0.10.")
	}
	link, err := s.repo.Connection(ctx, scope, connectionID)
	if errors.Is(err, domain.ErrNotFound) {
		return domain.Publication{}, apperror.New(apperror.NotFound, "delivery_connection_not_found", "Conecta primero el local con WariGoo.")
	}
	if err != nil {
		return domain.Publication{}, err
	}
	items, err := s.catalog.PublicMenu(ctx, scope, "", productID)
	if err != nil {
		return domain.Publication{}, err
	}
	if len(items) != 1 || items[0].ProductID != productID {
		return domain.Publication{}, apperror.New(apperror.NotFound, "delivery_product_not_found", "El plato no está habilitado en el catálogo del local.")
	}
	item := items[0]
	if item.IsCombo || item.HasModifiers {
		return domain.Publication{}, apperror.New(apperror.Invalid, "delivery_product_options_unsupported", "En esta etapa puedes publicar platos sin combos u opciones.")
	}
	name := strings.TrimSpace(item.Name)
	if name == "" || utf8.RuneCountInString(name) > 120 || utf8.RuneCountInString(item.Description) > 500 {
		return domain.Publication{}, apperror.New(apperror.Invalid, "delivery_product_text_length", "Revisa la longitud del nombre y la descripción del plato.")
	}
	publication, err := s.repo.PutPublication(ctx, scope, domain.Publication{
		ConnectionID: link.ID, ProductID: productID, AppPrice: price,
		Name: name, Description: item.Description, IsAvailable: item.Status == "available" || item.Status == "low",
	})
	if err != nil || s.queued || publication.Status != domain.Pending {
		return publication, err
	}
	// Entorno local sin Cloud Tasks: se despacha después de guardar el registro.
	// Un fallo transitorio conserva la publicación pendiente para reintento.
	if err := s.Process(ctx, publication.ID); err != nil {
		return publication, nil
	}
	return s.repo.Publication(ctx, publication.ID)
}

func (s *Service) Process(ctx context.Context, id string) error {
	if !idPattern.MatchString(id) {
		return apperror.New(apperror.Invalid, "invalid_delivery_publication", "Publicación inválida.")
	}
	publication, err := s.repo.Publication(ctx, id)
	if errors.Is(err, domain.ErrNotFound) {
		return nil
	}
	if err != nil || publication.Status != domain.Pending {
		return err
	}
	permanent, err := s.provider.Publish(ctx, publication)
	if permanent {
		return s.repo.Fail(ctx, id)
	}
	return err
}

func (s *Service) Confirm(ctx context.Context, input domain.Confirmation) error {
	if !idPattern.MatchString(input.ConnectionID) || !idPattern.MatchString(input.PublicationID) ||
		!idPattern.MatchString(input.ExternalProductID) || (input.Status != domain.Registered && input.Status != domain.Published) {
		return apperror.New(apperror.Invalid, "invalid_delivery_confirmation", "Confirmación de catálogo inválida.")
	}
	err := s.repo.Confirm(ctx, input)
	if errors.Is(err, domain.ErrNotFound) {
		return apperror.New(apperror.NotFound, "delivery_publication_not_found", "Publicación de catálogo no encontrada.")
	}
	return err
}
