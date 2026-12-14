package application

import (
	"context"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/thirdparties/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/thirdparties/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type scope = requestscope.Scope
type Authorizer interface {
	Authorize(context.Context, scope, string) error
}
type Audit interface {
	Record(context.Context, scope, string, string, string) error
}
type Repository interface {
	List(context.Context, scope, domain.Filter) (domain.Page, error)
	FiscalCountry(context.Context, scope, string) (string, error)
	Classifications(context.Context, scope) ([]domain.Classification, error)
	Save(context.Context, scope, string, domain.CompanyInput) (string, error)
	SetStatus(context.Context, scope, string, domain.StatusInput) error
	SaveClassification(context.Context, scope, string, domain.ClassificationInput) (domain.Classification, error)
	ResolveLegacy(context.Context, scope, string) (string, string, error)
}

type Service struct {
	repo  Repository
	work  unitofwork.Manager
	auth  Authorizer
	audit Audit
}

func New(repo Repository, work unitofwork.Manager, auth Authorizer, audit Audit) *Service {
	return &Service{repo: repo, work: work, auth: auth, audit: audit}
}

const (
	AdminView      = "third_parties.read"
	BenefitsView   = "benefits.associate"
	PurchasingView = "purchases.manage"
)

func (a *Service) viewFilter(ctx context.Context, s scope, view string, f domain.Filter) domain.Filter {
	f.Contacts = view == AdminView || view == PurchasingView
	f.Suppliers = view == PurchasingView || (view == AdminView && a.auth.Authorize(ctx, s, "purchases.read") == nil)
	f.Delivery = view == AdminView && a.auth.Authorize(ctx, s, "orders.read") == nil
	return f
}

func (a *Service) List(ctx context.Context, s scope, view string, f domain.Filter) (domain.Page, error) {
	if err := a.auth.Authorize(ctx, s, view); err != nil {
		return domain.Page{}, err
	}
	if view == BenefitsView {
		f.Status = "active"
	}
	if view == PurchasingView && f.Document == nil && len(strings.TrimSpace(f.Query)) < 3 {
		return domain.Page{}, invalid("Ingresa el documento fiscal o al menos tres caracteres del nombre.")
	}
	if f.Document != nil && view != AdminView {
		doc, err := domain.NormalizeDocument(*f.Document)
		if err != nil {
			return domain.Page{}, invalid(err.Error())
		}
		if doc.Normalized == "" {
			return domain.Page{}, invalid("Ingresa el documento fiscal o al menos tres caracteres del nombre.")
		}
		f.Document = &doc
	}
	f.Query = strings.TrimSpace(f.Query)
	if len(f.Query) > 180 || len(f.Types) > 50 || f.Page > 100000 || (f.ID != "" && !domain.ValidID(f.ID)) {
		return domain.Page{}, invalid("Revisa los filtros de búsqueda.")
	}
	for _, id := range f.Types {
		if !domain.ValidID(id) {
			return domain.Page{}, invalid("Selecciona clasificaciones válidas.")
		}
	}
	if f.Status != "" && f.Status != "active" && f.Status != "inactive" {
		return domain.Page{}, invalid("Selecciona un estado válido.")
	}
	f = a.viewFilter(ctx, s, view, f)
	if f.Document != nil && view == AdminView {
		return a.lookupLocalDocument(ctx, s, f)
	}
	return a.repo.List(ctx, s, f)
}

func (a *Service) lookupLocalDocument(ctx context.Context, s scope, f domain.Filter) (domain.Page, error) {
	tx, err := a.work.Begin(ctx, unitofwork.Options{ReadOnly: true, RepeatableRead: true})
	if err != nil {
		return domain.Page{}, err
	}
	defer tx.Rollback(ctx)
	country, err := a.repo.FiscalCountry(tx.Context(), s, "")
	if err != nil {
		return domain.Page{}, err
	}
	doc := domain.Document{Country: country, Type: domain.FiscalDocumentType(country), Number: f.Document.Number}
	if f.DocumentPrefix {
		doc, err = domain.NormalizeRUCPrefix(doc)
		f.Size = min(f.Size, 5)
	} else {
		doc, err = domain.NormalizeDocument(doc)
	}
	if err != nil {
		return domain.Page{}, invalid(err.Error())
	}
	if doc.Normalized == "" {
		return domain.Page{}, invalid("Ingresa el número de documento fiscal.")
	}
	f.Document = &doc
	out, err := a.repo.List(tx.Context(), s, f)
	if err != nil {
		return out, err
	}
	return out, tx.Commit(ctx)
}

func (a *Service) normalizeCompany(ctx context.Context, s scope, id string, input domain.CompanyInput) (domain.CompanyInput, error) {
	country, err := a.repo.FiscalCountry(ctx, s, id)
	if err != nil {
		return input, err
	}
	input.Country, input.Type = country, domain.FiscalDocumentType(country)
	input, err = domain.NormalizeCompany(input)
	if err != nil {
		return input, invalid(err.Error())
	}
	return input, nil
}

func (a *Service) Detail(ctx context.Context, s scope, id string) (domain.Company, error) {
	if err := a.auth.Authorize(ctx, s, AdminView); err != nil {
		return domain.Company{}, err
	}
	if !domain.ValidID(id) {
		return domain.Company{}, invalid("Selecciona una empresa válida.")
	}
	return a.detail(ctx, s, id)
}

func (a *Service) detail(ctx context.Context, s scope, id string) (domain.Company, error) {
	page, err := a.repo.List(ctx, s, a.viewFilter(ctx, s, AdminView, domain.Filter{ID: id, Page: 1, Size: 1}))
	if err != nil {
		return domain.Company{}, err
	}
	if len(page.Items) == 0 {
		return domain.Company{}, apperror.New(apperror.NotFound, "third_party_not_found", "La empresa externa no existe.")
	}
	return page.Items[0], nil
}

func (a *Service) Save(ctx context.Context, s scope, id string, raw domain.CompanyInput) (domain.Company, error) {
	var empty domain.Company
	if err := a.auth.Authorize(ctx, s, "third_parties.manage"); err != nil {
		return empty, err
	}
	if id != "" && (!domain.ValidID(id) || raw.Version == "") {
		return empty, invalid("Actualiza los datos de la empresa antes de guardar.")
	}
	if strings.TrimSpace(raw.Number) == "" {
		return empty, invalid("Ingresa el documento fiscal de la empresa.")
	}
	if id == "" && (raw.TypeIDs == nil || len(*raw.TypeIDs) == 0) {
		return empty, invalid("Selecciona al menos una clasificación activa.")
	}
	if raw.TypeIDs != nil && id != "" {
		if err := a.auth.Authorize(ctx, s, "third_parties.classify"); err != nil {
			return empty, err
		}
	}
	raw.Country, raw.Type = "", ""
	tx, err := idempotency.Begin[domain.Company](ctx, a.work, s, "third_party.save:"+id, raw)
	if err != nil {
		return empty, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	in, err := a.normalizeCompany(tx.Context(), s, id, raw)
	if err != nil {
		return empty, err
	}
	saved, err := a.repo.Save(tx.Context(), s, id, in)
	if err != nil {
		return empty, err
	}
	action := "third_party.created"
	if id != "" {
		action = "third_party.updated"
	}
	if err = a.audit.Record(tx.Context(), s, action, "third_party", saved); err != nil {
		return empty, err
	}
	if in.TypeIDs != nil {
		if err = a.audit.Record(tx.Context(), s, "third_party.classifications_updated", "third_party", saved); err != nil {
			return empty, err
		}
	}
	out, err := a.detail(tx.Context(), s, saved)
	if err != nil {
		return empty, err
	}
	return out, tx.CommitResult(ctx, out)
}

func (a *Service) Status(ctx context.Context, s scope, id string, in domain.StatusInput) (domain.Company, error) {
	var empty domain.Company
	if err := a.auth.Authorize(ctx, s, "third_parties.manage"); err != nil {
		return empty, err
	}
	if !domain.ValidID(id) || in.Version == "" {
		return empty, invalid("Selecciona una empresa vigente.")
	}
	tx, err := idempotency.Begin[domain.Company](ctx, a.work, s, "third_party.status:"+id, in)
	if err != nil {
		return empty, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	if err = a.repo.SetStatus(tx.Context(), s, id, in); err != nil {
		return empty, err
	}
	action := "third_party.deactivated"
	if in.Active {
		action = "third_party.reactivated"
	}
	if err = a.audit.Record(tx.Context(), s, action, "third_party", id); err != nil {
		return empty, err
	}
	out, err := a.detail(tx.Context(), s, id)
	if err != nil {
		return empty, err
	}
	return out, tx.CommitResult(ctx, out)
}

func (a *Service) Classifications(ctx context.Context, s scope) ([]domain.Classification, error) {
	if err := a.auth.Authorize(ctx, s, AdminView); err != nil {
		return nil, err
	}
	return a.repo.Classifications(ctx, s)
}

func (a *Service) SaveClassification(ctx context.Context, s scope, id string, raw domain.ClassificationInput) (domain.Classification, error) {
	var empty domain.Classification
	if err := a.auth.Authorize(ctx, s, "third_parties.classify"); err != nil {
		return empty, err
	}
	if id != "" && (!domain.ValidID(id) || raw.Version == "") {
		return empty, invalid("Selecciona una clasificación vigente.")
	}
	in, err := domain.NormalizeClassification(raw)
	if err != nil {
		return empty, invalid(err.Error())
	}
	tx, err := idempotency.Begin[domain.Classification](ctx, a.work, s, "third_party_type.save:"+id, in)
	if err != nil {
		return empty, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	out, err := a.repo.SaveClassification(tx.Context(), s, id, in)
	if err != nil {
		return empty, err
	}
	if err = a.audit.Record(tx.Context(), s, "third_party_type.saved", "third_party_type", out.ID); err != nil {
		return empty, err
	}
	return out, tx.CommitResult(ctx, out)
}

// The previous Benefits endpoint accepts supplier IDs and fields for compatibility.
// Its writes use the same identity, including inherited supplier projections.
func (a *Service) SaveLegacyInTx(ctx context.Context, s scope, id string, raw contracts.LegacyInput) (string, error) {
	if err := a.auth.Authorize(ctx, s, "third_parties.manage"); err != nil {
		return "", err
	}
	if id != "" && !domain.ValidID(id) {
		return "", invalid("Selecciona una empresa válida.")
	}
	var version string
	if id != "" {
		var err error
		id, version, err = a.repo.ResolveLegacy(ctx, s, id)
		if err != nil {
			return "", err
		}
	}
	in, err := a.normalizeCompany(ctx, s, id, domain.CompanyInput{
		Document: domain.Document{Number: raw.TaxID},
		Name:     raw.Name, Email: raw.Email, Phone: raw.Phone, Version: version,
	})
	if err != nil {
		return "", err
	}
	saved, err := a.repo.Save(ctx, s, id, in)
	if err != nil {
		return "", err
	}
	if raw.Active != nil {
		out, readErr := a.detail(ctx, s, saved)
		if readErr != nil {
			return "", readErr
		}
		if err = a.repo.SetStatus(ctx, s, saved, domain.StatusInput{Active: *raw.Active, Version: out.Version}); err != nil {
			return "", err
		}
	}
	return saved, a.audit.Record(ctx, s, "third_party.saved", "third_party", saved)
}

func invalid(msg string) error { return apperror.New(apperror.Invalid, "invalid_third_party", msg) }
