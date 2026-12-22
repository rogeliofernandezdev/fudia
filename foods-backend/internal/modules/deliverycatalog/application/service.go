package application

import (
	"context"
	"errors"
	"fmt"
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	menu "github.com/foods-platform/foods-backend/internal/modules/menu/contracts"
	noticecontracts "github.com/foods-platform/foods-backend/internal/modules/notifications/contracts"
	orders "github.com/foods-platform/foods-backend/internal/modules/orders/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/secretbox"
)

var idPattern = regexp.MustCompile(`(?i)^[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12}$`)
var codePattern = regexp.MustCompile(`^[A-Za-z0-9_-]{8,128}$`)
var pricePattern = regexp.MustCompile(`^\d{1,10}(?:\.\d{1,2})?$`)

type Repository interface {
	Workspace(context.Context, requestscope.Scope, []string) (domain.Workspace, error)
	EligibleCompany(context.Context, requestscope.Scope, string) (bool, error)
	Connection(context.Context, requestscope.Scope, string) (domain.Connection, error)
	SetConnectionSettings(context.Context, requestscope.Scope, string, *bool, *bool) (domain.Connection, error)
	SaveConnectionVerification(context.Context, requestscope.Scope, string, int64, int64, domain.Verification) error
	ConnectionCredential(context.Context, string, string) (domain.ConnectionCredential, error)
	SetOutboundCredential(context.Context, requestscope.Scope, string, domain.ConnectionCredential) error
	SaveConnection(context.Context, requestscope.Scope, domain.Connection, func(string) (domain.ConnectionCredential, error)) (domain.Connection, error)
	PutPublication(context.Context, requestscope.Scope, domain.Publication) (domain.Publication, error)
	Publication(context.Context, string) (domain.Publication, error)
	Confirm(context.Context, string, domain.Confirmation) error
	Fail(context.Context, string) error
}

type Catalog interface {
	PublicMenu(context.Context, requestscope.Scope, string, string) ([]menu.PublicMenuItem, error)
}

type Provider interface {
	Connect(context.Context, string, string) (remoteID, businessName string, err error)
	Publish(context.Context, domain.Publication) (permanentFailure bool, err error)
}

type Service struct {
	repo                 Repository
	catalog              Catalog
	registry             ProviderRegistry
	keys                 *secretbox.Keyring
	client               func(basePath, token string) Provider
	queued               bool
	stock                StockRepository
	incoming             IncomingRepository
	orders               orders.ExternalPickupWriter
	notices              noticecontracts.Publisher
	vendorProbes         map[string]VendorProbe
	settlements          SettlementRepository
	orderProgress        OrderProgressRepository
	prices               PriceRepository
	localWarigooBasePath string
}

func New(repo Repository, catalog Catalog, registry ProviderRegistry, keys *secretbox.Keyring, client func(basePath, token string) Provider, queued bool) *Service {
	return &Service{repo: repo, catalog: catalog, registry: registry, keys: keys, client: client, queued: queued}
}

func (s *Service) WithLocalWarigooBasePath(basePath string) *Service {
	s.localWarigooBasePath = domain.LocalWarigooBasePath(basePath)
	return s
}

func disabled() error {
	return apperror.New(apperror.Unavailable, "delivery_integration_disabled", "El proveedor de delivery todavía no está disponible.")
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
	configs, err := s.registry.Providers(ctx)
	if err != nil {
		return domain.Workspace{}, err
	}
	data, err := s.repo.Workspace(ctx, scope, productIDs)
	data.Providers = []domain.Provider{}
	for _, config := range configs {
		if config.Enabled && s.keys != nil {
			provider := config.Provider
			provider.BasePath = config.Origin + domain.DefaultProviderAPIPath
			data.Providers = append(data.Providers, provider)
		}
	}
	data.Enabled = len(data.Providers) > 0
	return data, err
}

func (s *Service) Connect(ctx context.Context, scope requestscope.Scope, companyID, provider, code, basePath, token string) (domain.Connection, error) {
	if !idPattern.MatchString(companyID) || !codePattern.MatchString(code) {
		return domain.Connection{}, apperror.New(apperror.Invalid, "invalid_delivery_pairing", "Revisa el código de vinculación.")
	}
	valid, err := s.repo.EligibleCompany(ctx, scope, companyID)
	if err != nil {
		return domain.Connection{}, err
	}
	if !valid {
		return domain.Connection{}, apperror.New(apperror.NotFound, "delivery_company_not_found", "Selecciona una empresa de delivery activa.")
	}
	config, auth, err := s.activeProvider(ctx, provider)
	if err != nil {
		return domain.Connection{}, err
	}
	var buildCredential func(string) (domain.ConnectionCredential, error)
	token = strings.TrimSpace(token)
	if basePath != "" || token != "" {
		basePath, err = s.normalizeConnectionBasePath(basePath, config)
		if err != nil {
			return domain.Connection{}, err
		}
		if !validToken(token) || token == auth.Callback {
			return domain.Connection{}, apperror.New(apperror.Invalid, "invalid_delivery_credentials", "Ingresa el token válido entregado por el proveedor.")
		}
		auth.BasePath, auth.Outbound = basePath, token
		buildCredential = func(id string) (domain.ConnectionCredential, error) {
			return s.sealOutboundCredential(config, id, basePath, token)
		}
	}
	remoteID, business, err := s.client(auth.BasePath, auth.Outbound).Connect(ctx, code, scope.LocationID)
	if err != nil {
		return domain.Connection{}, err
	}
	if !idPattern.MatchString(remoteID) || strings.TrimSpace(business) == "" {
		return domain.Connection{}, apperror.New(apperror.Unavailable, "invalid_delivery_response", "La respuesta del proveedor no se pudo verificar.")
	}
	link, err := s.repo.SaveConnection(ctx, scope, domain.Connection{CompanyID: companyID, Provider: provider, RemoteID: remoteID, BusinessName: business}, buildCredential)
	if errors.Is(err, domain.ErrLinkConflict) {
		return link, apperror.New(apperror.Conflict, "delivery_connection_conflict", "Este local ya está vinculado a otro negocio o empresa externa.")
	}
	return link, err
}

func (s *Service) Publish(ctx context.Context, scope requestscope.Scope, connectionID, productID, appPrice string) (domain.Publication, error) {
	if !idPattern.MatchString(connectionID) || !idPattern.MatchString(productID) {
		return domain.Publication{}, apperror.New(apperror.Invalid, "invalid_delivery_publication", "Selecciona un plato válido para publicar.")
	}
	link, err := s.repo.Connection(ctx, scope, connectionID)
	if errors.Is(err, domain.ErrNotFound) {
		return domain.Publication{}, apperror.New(apperror.NotFound, "delivery_connection_not_found", "Conecta primero el local con el proveedor.")
	}
	if err != nil {
		return domain.Publication{}, err
	}
	if !link.Active {
		return domain.Publication{}, apperror.New(apperror.Conflict, "delivery_connection_paused", "Activa la conexión antes de publicar.")
	}
	config, auth, err := s.activeProvider(ctx, link.Provider)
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
	rawPrice := strings.TrimSpace(appPrice)
	if rawPrice == "" {
		rawPrice = strings.TrimSpace(item.Price)
	}
	price, ok := normalizeDeliveryPrice(rawPrice, config.PriceStepCents)
	if !ok {
		return domain.Publication{}, apperror.New(apperror.Invalid, "invalid_delivery_price_step",
			fmt.Sprintf("El precio para %s debe ser múltiplo de %.2f.", config.Name, float64(config.PriceStepCents)/100))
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
	if err := s.send(ctx, publication, config, auth); err != nil {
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
	config, auth, err := s.activeProvider(ctx, publication.Provider)
	if err != nil {
		return err
	}
	return s.send(ctx, publication, config, auth)
}

func (s *Service) send(ctx context.Context, publication domain.Publication, config domain.ProviderConfig, auth credentials) error {
	auth, _, err := s.connectionCredentials(ctx, publication.ConnectionID, config, auth)
	if err != nil {
		return err
	}
	permanent, err := s.client(auth.BasePath, auth.Outbound).Publish(ctx, publication)
	if permanent {
		return s.repo.Fail(ctx, publication.ID)
	}
	return err
}

func (s *Service) Confirm(ctx context.Context, provider string, input domain.Confirmation) error {
	if !idPattern.MatchString(input.ConnectionID) || !idPattern.MatchString(input.PublicationID) ||
		!idPattern.MatchString(input.ExternalProductID) || !validOptionalReference(input.ProviderProductID) || (input.Status != domain.Registered && input.Status != domain.Published) {
		return apperror.New(apperror.Invalid, "invalid_delivery_confirmation", "Confirmación de catálogo inválida.")
	}
	err := s.repo.Confirm(ctx, provider, input)
	if errors.Is(err, domain.ErrNotFound) {
		return apperror.New(apperror.NotFound, "delivery_publication_not_found", "Publicación de catálogo no encontrada.")
	}
	return err
}

func normalizeDeliveryPrice(price string, step int) (string, bool) {
	if step < 1 || !pricePattern.MatchString(price) {
		return "", false
	}
	whole, fraction, _ := strings.Cut(price, ".")
	units, err := strconv.ParseInt(whole, 10, 64)
	if err != nil {
		return "", false
	}
	cents, err := strconv.ParseInt((fraction + "00")[:2], 10, 64)
	if err != nil {
		return "", false
	}
	if (units*100+cents)%int64(step) != 0 {
		return "", false
	}
	return fmt.Sprintf("%d.%02d", units, cents), true
}

func priceAllowed(price string, step int) bool {
	_, ok := normalizeDeliveryPrice(price, step)
	return ok
}
