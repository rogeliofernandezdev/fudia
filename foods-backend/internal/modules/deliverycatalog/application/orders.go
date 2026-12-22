package application

import (
	"context"
	"crypto/sha256"
	"encoding/json"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"unicode/utf8"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
	noticecontracts "github.com/foods-platform/foods-backend/internal/modules/notifications/contracts"
	orders "github.com/foods-platform/foods-backend/internal/modules/orders/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type IncomingRepository interface {
	SetOrderCredential(context.Context, requestscope.Scope, string, []byte) error
	AuthenticateOrderConnection(context.Context, string, string, []byte) (string, error)
	ReceiveExternalOrder(context.Context, string, []byte, domain.ExternalOrderInput, []byte) (domain.ExternalOrder, bool, error)
	ExternalOrders(context.Context, requestscope.Scope) ([]domain.ExternalOrder, error)
	ExternalOrder(context.Context, string, string) (domain.ExternalOrder, error)
	ScopedExternalOrder(context.Context, requestscope.Scope, string) (domain.ExternalOrder, error)
	DecideExternalOrder(context.Context, requestscope.Scope, string, string, string, string) error
	CancelExternalOrder(context.Context, string, string, string) error
	CancelApprovedExternalOrder(context.Context, string, string, string, string) error
}

func (s *Service) WithIncoming(repo IncomingRepository, writer orders.ExternalPickupWriter) *Service {
	s.incoming, s.orders = repo, writer
	return s
}

func (s *Service) WithNotices(notices noticecontracts.Publisher) *Service {
	s.notices = notices
	return s
}

func (s *Service) SetOrderCredential(ctx context.Context, scope requestscope.Scope, id, raw string) error {
	if !validToken(raw) {
		return apperror.New(apperror.Invalid, "invalid_delivery_credentials", "Usa una credencial de al menos 32 caracteres sin espacios.")
	}
	link, err := s.scopedConnection(ctx, scope, id)
	if err != nil {
		return err
	}
	config, providerAuth, err := s.providerCredentials(ctx, link.Provider, false)
	if err != nil {
		return err
	}
	providerAuth, _, err = s.connectionCredentials(ctx, link.ID, config, providerAuth)
	if err != nil {
		return err
	}
	if raw == providerAuth.Outbound || raw == providerAuth.Callback {
		return apperror.New(apperror.Invalid, "invalid_delivery_credentials", "Usa una credencial exclusiva para este local.")
	}
	digest := sha256.Sum256([]byte(raw))
	return externalOrderError(s.incoming.SetOrderCredential(ctx, scope, id, digest[:]))
}

func (s *Service) orderConnection(ctx context.Context, provider, remote, authorization string) (string, []byte, error) {
	raw, ok := strings.CutPrefix(authorization, "Bearer ")
	if !ok || !validToken(raw) || !domain.ValidProvider(provider) || !idPattern.MatchString(remote) {
		return "", nil, apperror.New(apperror.Unauthenticated, "invalid_delivery_credentials", "Identidad de integración inválida.")
	}
	digest := sha256.Sum256([]byte(raw))
	id, err := s.incoming.AuthenticateOrderConnection(ctx, provider, remote, digest[:])
	if errors.Is(err, domain.ErrNotFound) {
		err = apperror.New(apperror.Unauthenticated, "invalid_delivery_credentials", "Identidad de integración inválida.")
	}
	return id, digest[:], err
}

var currencyCode = regexp.MustCompile(`^[A-Z]{3}$`)

const maxOrderMinor = int64(999999999999)

func minorAmount(number *int64) int64 {
	if number == nil {
		return 0
	}
	return *number
}

func validMinor(number *int64) bool {
	return minorAmount(number) >= 0 && minorAmount(number) <= maxOrderMinor
}

func validateOrder(in domain.ExternalOrderInput) error {
	invalid := apperror.New(apperror.Invalid, "invalid_external_order", "Revisa el identificador, los platos y los importes del pedido.")
	if !externalReference.MatchString(in.ExternalID) || in.CreatedAt.IsZero() || len(in.Lines) < 1 || len(in.Lines) > 50 ||
		utf8.RuneCountInString(in.CustomerName) > 120 || utf8.RuneCountInString(in.Notes) > 500 || !currencyCode.MatchString(in.Amounts.Currency) {
		return invalid
	}
	a := in.Amounts
	if a.TotalMinor == nil {
		return invalid
	}
	for _, n := range []*int64{a.TotalMinor, a.DiscountMinor, a.TaxIncludedMinor, a.DeliveryMinor, a.TipMinor, a.FeeMinor, a.CommissionMinor, a.CommissionTaxMinor, a.RestaurantCollectMinor, a.RestaurantReceivableMinor, a.RestaurantPayableMinor} {
		if !validMinor(n) {
			return invalid
		}
	}
	var goods int64
	for _, line := range in.Lines {
		if !idPattern.MatchString(line.ProductID) || line.Quantity < 1 || line.Quantity > 99 || line.UnitMinor == nil ||
			!validMinor(line.UnitMinor) || minorAmount(line.UnitMinor) > 99999999999 || !validMinor(line.OriginalUnitMinor) ||
			!validMinor(line.DiscountMinor) || utf8.RuneCountInString(line.Note) > 300 {
			return invalid
		}
		subtotal := int64(line.Quantity) * minorAmount(line.UnitMinor)
		if minorAmount(line.DiscountMinor) > subtotal {
			return invalid
		}
		goods += subtotal - minorAmount(line.DiscountMinor)
	}
	customer := goods - minorAmount(a.DiscountMinor) + minorAmount(a.DeliveryMinor) + minorAmount(a.TipMinor) + minorAmount(a.FeeMinor)
	if minorAmount(a.DiscountMinor) > goods || customer != *a.TotalMinor || minorAmount(a.TaxIncludedMinor) > *a.TotalMinor ||
		minorAmount(a.RestaurantCollectMinor) > *a.TotalMinor {
		return invalid
	}
	return nil
}

func (s *Service) ReceiveOrder(ctx context.Context, provider, auth string, in domain.ExternalOrderInput) (domain.ExternalOrder, bool, error) {
	link, token, err := s.orderConnection(ctx, provider, in.ConnectionID, auth)
	if err != nil {
		return domain.ExternalOrder{}, false, err
	}
	if err = validateOrder(in); err != nil {
		return domain.ExternalOrder{}, false, err
	}
	in.CreatedAt = in.CreatedAt.UTC()
	for i := range in.Lines {
		in.Lines[i].ProductID = strings.ToLower(in.Lines[i].ProductID)
	}
	in.ConnectionID = strings.ToLower(in.ConnectionID)
	body, err := json.Marshal(in)
	if err != nil {
		return domain.ExternalOrder{}, false, err
	}
	digest := sha256.Sum256(body)
	order, created, err := s.incoming.ReceiveExternalOrder(ctx, link, token, in, digest[:])
	if err != nil {
		return order, created, externalOrderError(err)
	}
	if created && s.notices != nil {
		products := 0
		var dishMinor int64
		for _, line := range in.Lines {
			products += line.Quantity
			dishMinor += int64(line.Quantity)*minorAmount(line.UnitMinor) - minorAmount(line.DiscountMinor)
		}
		if in.Amounts.RestaurantCollectMinor != nil && !in.Amounts.PrepaidOnPlatform() {
			dishMinor = *in.Amounts.RestaurantCollectMinor
		}
		total := noticecontracts.Money(order.CurrencySymbol, fmt.Sprintf("%.2f", float64(dishMinor)/100))
		_ = s.notices.Publish(ctx, requestscope.Scope{OrganizationID: order.OrganizationID, LocationID: order.LocationID},
			noticecontracts.ExternalDeliveryOrder(order.ID, order.ProviderName, strings.TrimSpace(in.CustomerName), products, total))
	}
	return order, created, nil
}

func (s *Service) ReadOrder(ctx context.Context, provider, auth, connection, id string) (domain.ExternalOrder, error) {
	link, _, err := s.orderConnection(ctx, provider, connection, auth)
	if err != nil {
		return domain.ExternalOrder{}, err
	}
	if !externalReference.MatchString(id) {
		return domain.ExternalOrder{}, externalOrderError(domain.ErrNotFound)
	}
	out, err := s.incoming.ExternalOrder(ctx, link, id)
	return out, externalOrderError(err)
}

func (s *Service) CancelOrder(ctx context.Context, provider, auth, id, connection, reason string) error {
	link, _, err := s.orderConnection(ctx, provider, connection, auth)
	if err != nil {
		return err
	}
	if !externalReference.MatchString(id) || !validOrderReason(reason) {
		return invalidOrderReason()
	}
	reason = strings.TrimSpace(reason)
	entry, err := s.incoming.ExternalOrder(ctx, link, id)
	if err != nil {
		return externalOrderError(err)
	}
	switch entry.Status {
	case "received", "cancelled":
		return externalOrderError(s.incoming.CancelExternalOrder(ctx, link, id, reason))
	case "accepted":
		if s.orders == nil {
			return disabled()
		}
		scope := requestscope.Scope{OrganizationID: entry.OrganizationID, LocationID: entry.LocationID}
		_, err = s.orders.CancelExternalPickup(ctx, scope, entry.OrderID, func(tx context.Context, order orders.Order) error {
			return externalOrderError(s.incoming.CancelApprovedExternalOrder(tx, link, id, order.ID, reason))
		})
		return err
	default:
		return externalOrderError(domain.ErrOrderConflict)
	}
}

func (s *Service) ListOrders(ctx context.Context, scope requestscope.Scope) ([]domain.ExternalOrder, error) {
	return s.incoming.ExternalOrders(ctx, scope)
}

func (s *Service) DecideOrder(ctx context.Context, scope requestscope.Scope, id, decision, reason string) (domain.ExternalOrder, error) {
	if !idPattern.MatchString(id) {
		return domain.ExternalOrder{}, externalOrderError(domain.ErrNotFound)
	}
	in, err := s.incoming.ScopedExternalOrder(ctx, scope, id)
	if err != nil {
		return in, externalOrderError(err)
	}
	switch decision {
	case "accept":
		if in.Status == "accepted" {
			return in, nil
		}
		if in.Status != "received" {
			return in, externalOrderError(domain.ErrOrderConflict)
		}
		err = s.approveOrder(ctx, scope, in)
	case "reject":
		if !validOrderReason(reason) {
			return in, invalidOrderReason()
		}
		err = s.incoming.DecideExternalOrder(ctx, scope, id, "rejected", "", strings.TrimSpace(reason))
	default:
		err = apperror.New(apperror.Invalid, "invalid_external_decision", "Selecciona una decisión válida.")
	}
	if err != nil {
		return in, externalOrderError(err)
	}
	out, err := s.incoming.ScopedExternalOrder(ctx, scope, id)
	return out, externalOrderError(err)
}

func (s *Service) approveOrder(ctx context.Context, scope requestscope.Scope, in domain.ExternalOrder) error {
	a := in.Input.Amounts
	if a.Currency != in.Currency || a.Currency != "PEN" || minorAmount(a.DiscountMinor) != 0 || s.orders == nil {
		return unhandledPayment()
	}
	request := orders.ExternalPickup{Reference: in.ID, CustomerName: strings.TrimSpace(in.Input.CustomerName), Notes: in.Input.Notes}
	if request.CustomerName == "" {
		request.CustomerName = "Pedido externo"
	}
	var goods int64
	for _, line := range in.Input.Lines {
		if minorAmount(line.DiscountMinor) != 0 {
			return unhandledPayment()
		}
		goods += int64(line.Quantity) * minorAmount(line.UnitMinor)
		request.Lines = append(request.Lines, orders.ExternalPickupLine{
			ProductID: line.ProductID, Quantity: line.Quantity, UnitMinor: minorAmount(line.UnitMinor), Note: line.Note,
		})
	}
	// El local cobra todos los platos o ninguno, si el cliente ya pagó en la app.
	if a.RestaurantCollectMinor == nil || goods != *a.RestaurantCollectMinor && !a.PrepaidOnPlatform() {
		return unhandledPayment()
	}
	request.BeforeCommit = func(tx context.Context, order orders.Order) error {
		return externalOrderError(s.incoming.DecideExternalOrder(tx, scope, in.ID, "accepted", order.ID, ""))
	}
	_, err := s.orders.CreateExternalPickup(ctx, scope, request)
	return err
}

func validOrderReason(reason string) bool {
	n := utf8.RuneCountInString(strings.TrimSpace(reason))
	return n >= 1 && n <= 300
}

func invalidOrderReason() error {
	return apperror.New(apperror.Invalid, "invalid_external_order_reason", "Indica un motivo de hasta 300 caracteres.")
}

func unhandledPayment() error {
	return apperror.New(apperror.Conflict, "external_order_terms_unsupported", "Revisa la moneda, los descuentos y el importe que debe cobrar el local.")
}

func externalOrderError(err error) error {
	switch {
	case errors.Is(err, domain.ErrNotFound):
		return apperror.New(apperror.NotFound, "external_order_not_found", "El pedido o la conexión no está disponible.")
	case errors.Is(err, domain.ErrOrderCredential):
		return apperror.New(apperror.Conflict, "external_order_credential_in_use", "Usa una credencial exclusiva para este local.")
	case errors.Is(err, domain.ErrOrderConflict):
		return apperror.New(apperror.Conflict, "external_order_conflict", "El pedido ya existe con otros datos o su estado cambió.")
	case errors.Is(err, domain.ErrOrderProduct):
		return apperror.New(apperror.Conflict, "external_order_product_unmapped", "Un plato del pedido no tiene una publicación válida en este local.")
	default:
		return err
	}
}

func (s *Service) AcceptOrder(ctx context.Context, provider, auth, id, connection string) (domain.ExternalOrder, error) {
	link, _, err := s.orderConnection(ctx, provider, connection, auth)
	if err != nil {
		return domain.ExternalOrder{}, err
	}
	if !externalReference.MatchString(id) {
		return domain.ExternalOrder{}, externalOrderError(domain.ErrNotFound)
	}
	entry, err := s.incoming.ExternalOrder(ctx, link, id)
	if err != nil {
		return entry, externalOrderError(err)
	}
	scope := requestscope.Scope{OrganizationID: entry.OrganizationID, LocationID: entry.LocationID}
	return s.DecideOrder(ctx, scope, entry.ID, "accept", "")
}
