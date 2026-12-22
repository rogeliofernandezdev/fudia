package application

import (
	"context"
	"errors"
	audit "github.com/foods-platform/foods-backend/internal/modules/audit/application"
	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
	einvoicing "github.com/foods-platform/foods-backend/internal/modules/einvoicing/contracts"
	ordercontracts "github.com/foods-platform/foods-backend/internal/modules/orders/contracts"
	orgcontracts "github.com/foods-platform/foods-backend/internal/modules/organizations/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
	"math"
	"strconv"
	"strings"
	"time"
)

type scope = requestscope.Scope
type POSFilter struct {
	Query, From, To, Status string
	Channel                 string
	CollectionShiftID       string
	// Ready deja solo los pedidos que el cobro aceptaría ahora
	// (domain.PaymentReady): asociar un pago detectado nunca ofrece un pedido
	// que luego se rechace por cuenta abierta o pedido no listo.
	Ready      bool
	Page, Size int
}
type POSPage struct {
	ChannelOptions []map[string]string      `json:"channelOptions"`
	Items          []domain.PosOrderSummary `json:"items"`
	Total          int                      `json:"total"`
	// AmountTotal suma lo cobrado neto (pagos menos devoluciones) de todo el filtro, no solo de la página;
	// las fechas se interpretan en la zona horaria del local.
	AmountTotal string `json:"amountTotal"`
	Page        int    `json:"page"`
	PageSize    int    `json:"pageSize"`
}
type POSOrderDetail struct {
	Benefits         []domain.AppliedBenefit      `json:"benefits"`
	PayableItems     []domain.PayableItem         `json:"payableItems"`
	ItemPaymentIssue string                       `json:"itemPaymentIssue,omitempty"`
	HasItemPayments  bool                         `json:"hasItemPayments"`
	TipPolicy        *domain.TipPolicy            `json:"tipPolicy,omitempty"`
	Tip              *domain.TipView              `json:"tip,omitempty"`
	ReceiptContext   domain.PaymentReceiptContext `json:"receiptContext"`
	ReceiptSummary   domain.PaymentReceiptSummary `json:"receiptSummary"`
	Order            ordercontracts.Order         `json:"order"`
	PaidAmount       string                       `json:"paidAmount"`
	RemainingAmount  string                       `json:"remainingAmount"`
	PaymentStatus    string                       `json:"paymentStatus"`
	Payments         []domain.PaymentView         `json:"payments"`
	// FiscalDocument is the electronic document delivered for the order, if any.
	FiscalDocument *domain.FiscalDocumentRef `json:"fiscalDocument,omitempty"`
	// Deposits son las garantías de reserva cobradas hoy que la cuenta puede descontar.
	Deposits []domain.DepositOption `json:"deposits"`
}
type PaymentOrders interface {
	RequireDelivered(context.Context, scope, string, string) error
	CompleteDeliveredAccount(context.Context, scope, string) (bool, error)
	PaymentOrder(context.Context, scope, string) (ordercontracts.Order, error)
}
type Payments struct {
	benefits   *Benefits
	tips       *Tips
	repo       PaymentRepository
	work       unitofwork.Manager
	audit      audit.Repository
	methods    ExpenseMethods
	orders     PaymentOrders
	authorizer PermissionAuthorizer
	fiscal     einvoicing.Issuer
	deposits   DepositRepository
	taxes      orgcontracts.TaxResolver
}

// WithTaxes lets the sales note split the total into taxed base and tax.
func (a *Payments) WithTaxes(taxes orgcontracts.TaxResolver) *Payments { a.taxes = taxes; return a }

func NewPayments(repo PaymentRepository, work unitofwork.Manager, audit audit.Repository, methods ExpenseMethods, orders PaymentOrders) *Payments {
	return &Payments{repo: repo, work: work, audit: audit, methods: methods, orders: orders}
}
func paymentFailure(k apperror.Kind, c, m string) error { return apperror.New(k, c, m) }
func validPOSDates(from, to string) bool {
	for _, d := range []string{from, to} {
		if d != "" {
			if _, err := time.Parse("2006-01-02", d); err != nil {
				return false
			}
		}
	}
	return true
}

type PaymentRepository interface {
	SavePaymentItems(context.Context, scope, string, []domain.PaymentItem) error
	CanReadAllShifts(context.Context, scope) (bool, error)
	IsPlatformAdmin(context.Context, scope) (bool, error)
	OwnsCollectionOrder(context.Context, scope, string) (bool, error)
	CollectionShift(context.Context, scope) (*domain.CollectionShift, error)
	CollectionOrderVisible(context.Context, scope, string, string) (bool, error)
	CurrentShift(ctx context.Context, s scope) (string, error)
	ExpectedCash(ctx context.Context, s scope, shiftID string) (float64, error)
	RequireShiftAssignment(ctx context.Context, s scope, shiftID string) error
	OrderPayments(ctx context.Context, s scope, orderID string) ([]domain.PaymentView, error)
	Payment(ctx context.Context, s scope, id string) (domain.PaymentView, error)
	LockPaymentOrder(ctx context.Context, s scope, in domain.PaymentInput) (string, string, float64, bool, string, bool, error)
	PaidForOrder(ctx context.Context, s scope, in domain.PaymentInput) (float64, error)
	// ExternalOrderTerms dice si el pedido es de una plataforma y si ya se pagó en su app.
	ExternalOrderTerms(ctx context.Context, s scope, orderID string) (domain.ExternalOrderTerms, error)
	EnsurePlatformMethod(ctx context.Context, s scope) error
	CreatePayment(ctx context.Context, s scope, in domain.PaymentInput, shiftID string) (string, error)
	SaleMovement(ctx context.Context, s scope, in domain.PaymentInput, shiftID string, id string, orderCode string) (int64, error)
	LockRefundPayment(ctx context.Context, s scope, id string) (bool, string, string, float64, bool, bool, float64, error)
	CreateRefund(ctx context.Context, s scope, id string, in domain.RefundInput, shiftID string) (string, error)
	RefundMovement(ctx context.Context, s scope, in domain.RefundInput, shiftID string, refundID string, orderCode string) (int64, error)
	LockBatchOrder(ctx context.Context, s scope, in domain.PaymentBatchInput) (string, string, float64, bool, string, bool, error)
	BatchPaid(ctx context.Context, s scope, in domain.PaymentBatchInput) (float64, error)
	CreateBatchPayment(ctx context.Context, s scope, in domain.PaymentBatchInput, shiftID string, p domain.PaymentLine) (string, error)
	BatchSaleMovement(ctx context.Context, s scope, shiftID string, id string, p domain.PaymentLine, orderCode string) (int64, error)
	POSOrders(ctx context.Context, s scope, f POSFilter) (POSPage, error)
	ReceiptContext(ctx context.Context, s scope) (domain.PaymentReceiptContext, error)
	CustomerDocument(ctx context.Context, s scope, customerID string) (string, string, error)
}

func (a *Payments) Create(ctx context.Context, s scope, in domain.PaymentInput) (domain.PaymentView, error) {
	return a.create(ctx, s, in, nil, nil)
}

type PaymentWithBenefitResult struct {
	Payment *domain.PaymentView `json:"payment,omitempty"`
	Account *POSOrderDetail     `json:"account,omitempty"`
}

func (a *Payments) CreateWithBenefit(ctx context.Context, s scope, in domain.PaymentWithBenefitInput) (PaymentWithBenefitResult, error) {
	if a.benefits == nil {
		return PaymentWithBenefitResult{}, paymentFailure(apperror.Unavailable, "benefits_unavailable", "No pudimos aplicar el beneficio.")
	}
	if idempotency.Key(ctx) == "" || in.Benefit.ExpectedTotal == "" || strings.TrimSpace(in.OrderID) == "" {
		return PaymentWithBenefitResult{}, paymentFailure(apperror.Invalid, "invalid_benefit_payment", "Revisa el beneficio antes de cobrar.")
	}
	in.Benefit.ShiftID = ""
	if in.Amount == 0 && strings.TrimSpace(in.DepositPaymentID) == "" {
		if in.Benefit.ExpectedTotal != "0.00" || in.Tip != nil || in.Fiscal != nil || len(in.Items) != 0 {
			return PaymentWithBenefitResult{}, paymentFailure(apperror.Invalid, "invalid_benefit_payment", "Solo puedes cerrar sin cobrar si el beneficio cubre todo el saldo.")
		}
		in.Benefit.ShiftID = in.ShiftID
		out, err := a.benefits.Apply(ctx, s, in.OrderID, in.Benefit)
		if err != nil {
			return PaymentWithBenefitResult{}, err
		}
		return PaymentWithBenefitResult{Account: &out}, nil
	}
	payment, err := a.create(ctx, s, in.PaymentInput, nil, &in.Benefit)
	if err != nil {
		return PaymentWithBenefitResult{}, err
	}
	return PaymentWithBenefitResult{Payment: &payment}, nil
}

func (a *Payments) create(ctx context.Context, s scope, in domain.PaymentInput, confirm func(context.Context, string) error, benefit *domain.BenefitInput) (domain.PaymentView, error) {
	var result domain.PaymentView
	in.DepositPaymentID = strings.TrimSpace(in.DepositPaymentID)
	// Con una garantía que cubre todo el saldo, el cobro puede ser de cero.
	withDeposit := in.DepositPaymentID != ""
	if strings.TrimSpace(in.OrderID) == "" || in.Amount < 0 || (in.Amount == 0 && (!withDeposit || in.Tip != nil)) {
		return result, paymentFailure(apperror.Invalid, "invalid_payment", "Revisa los datos del cobro.")
	}
	in.OrderID = strings.TrimSpace(in.OrderID)
	in.Reference = strings.TrimSpace(in.Reference)
	if len(in.Reference) > 120 {
		return result, paymentFailure(apperror.Invalid, "invalid_payment", "La referencia no puede superar 120 caracteres.")
	}

	if confirm != nil {
		ctx = idempotency.WithKey(ctx, "")
	}
	operation := "billing.payments.create"
	var attempt any = in
	if benefit != nil {
		operation = "billing.payments.with-benefit"
		attempt = domain.PaymentWithBenefitInput{PaymentInput: in, Benefit: benefitIdempotencyInput(*benefit)}
	}
	tx, err := idempotency.Begin[domain.PaymentView](ctx, a.work, s, operation, attempt)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}

	in.Method = strings.TrimSpace(in.Method)
	methodDef := domain.PaymentMethodView{Code: domain.PlatformPaymentMethod, Name: domain.PlatformPaymentMethodName}
	if in.Method != domain.PlatformPaymentMethod {
		methodDef, err = a.methods.Find(tx.Context(), s.OrganizationID, in.Method, "sales")
	}
	if errors.Is(err, ErrNotFound) {
		return result, paymentFailure(apperror.Invalid, "invalid_payment_method", "Selecciona un medio de pago activo.")
	}
	if err != nil {
		return result, paymentFailure(apperror.Unavailable, "payment_methods_unavailable", "No pudimos validar el medio de pago.")
	}

	shiftID, err := a.collectionPaymentShift(tx.Context(), s, in.ShiftID)
	if err != nil {
		return result, err
	}
	if benefit != nil {
		selected := *benefit
		selected.ShiftID = shiftID
		if err := a.benefits.insertInTx(tx.Context(), s, in.OrderID, selected); err != nil {
			return result, err
		}
		if err := a.benefits.setTotals(tx.Context(), s, in.OrderID); err != nil {
			return result, err
		}
	}

	var orderCode, status, channel string
	var completed, billClosed bool
	var total, paid float64
	err = func() error {
		var err error
		orderCode, status, total, completed, channel, billClosed, err = a.repo.LockPaymentOrder(tx.Context(), s, in)
		return err
	}()
	if errors.Is(err, ErrNotFound) {
		return result, paymentFailure(apperror.NotFound, "order_not_found", "El pedido no existe en este local.")
	}
	if err != nil {
		return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos validar el pedido.")
	}
	if err := a.requireCollectionOrder(tx.Context(), s, in.OrderID); err != nil {
		return result, err
	}
	terms, err := a.requirePlatformMethod(tx.Context(), s, in.OrderID, in.Method)
	if err != nil {
		return result, err
	}
	if terms.PlatformPaid && (withDeposit || in.Tip != nil || len(in.Items) > 0 || benefit != nil) {
		return result, paymentFailure(apperror.Conflict, "platform_payment_only", "El cliente ya pagó este pedido en la app: solo puedes registrar ese pago completo.")
	}
	if err = func() error { var err error; paid, err = a.repo.PaidForOrder(tx.Context(), s, in); return err }(); err != nil {
		return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos validar el saldo pendiente.")
	}
	salon := channel == "salon"
	if !domain.PaymentReady(channel, status, completed, billClosed) {
		return result, paymentFailure(apperror.Conflict, "order_not_ready_for_payment", "Cierra la cuenta de la mesa antes de cobrar. El pedido debe seguir abierto.")
	}
	remaining := math.Max(0, total-paid)
	if salon {
		if err := a.orders.RequireDelivered(tx.Context(), s, in.OrderID, status); err != nil {
			return result, err
		}
	}
	items, err := a.preparePaymentItems(tx.Context(), s, in, paid)
	if err != nil {
		return result, err
	}
	if len(items) > 0 && in.Tip != nil && in.Amount+0.00001 < remaining {
		return result, paymentFailure(apperror.Conflict, "item_tip_requires_final_payment", "La propina de la cuenta se registra una sola vez, en el último cobro.")
	}
	if withDeposit {
		discounted, err := a.applyDeposit(tx.Context(), s, in.OrderID, in.DepositPaymentID, remaining)
		if err != nil {
			return result, err
		}
		remaining -= discounted
	}
	if in.Amount > remaining+0.00001 {
		return result, paymentFailure(apperror.Conflict, "payment_exceeds_remaining", "El cobro supera el saldo pendiente del pedido.")
	}
	if terms.External && in.Amount+0.00001 < remaining {
		return result, externalFullPayment()
	}
	if in.Amount == 0 && remaining > 0.00001 {
		return result, paymentFailure(apperror.Invalid, "invalid_payment", "Revisa los datos del cobro.")
	}

	// Sin importe, la garantía saldó la cuenta: el cobro que se devuelve es el suyo.
	id := in.DepositPaymentID
	if in.Amount > 0 {
		err = func() error { var err error; id, err = a.repo.CreatePayment(tx.Context(), s, in, shiftID); return err }()
		if err != nil {
			return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos registrar el cobro.")
		}
	}

	if len(items) > 0 {
		if err := a.repo.SavePaymentItems(tx.Context(), s, id, items); err != nil {
			return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos registrar los productos de este cobro.")
		}
	}
	if in.Amount > 0 && methodDef.AffectsCash {
		if _, err := a.repo.SaleMovement(tx.Context(), s, in, shiftID, id, orderCode); err != nil {
			return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos reflejar el cobro en caja.")
		}
	}
	if in.Tip != nil {
		if a.tips == nil {
			return result, paymentFailure(apperror.Unavailable, "tips_unavailable", "La gestión de propinas no está disponible.")
		}
		if err = a.tips.RecordPayment(tx.Context(), s, in.OrderID, id, shiftID, in.Tip, methodDef.AffectsCash); err != nil {
			return result, err
		}
	}
	if err := a.assignPendingBenefitsToShift(tx.Context(), s, in.OrderID, shiftID); err != nil {
		return result, err
	}
	closed, err := a.orders.CompleteDeliveredAccount(tx.Context(), s, in.OrderID)
	if err != nil {
		return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos finalizar la cuenta del pedido.")
	}
	fiscal, err := a.requestFiscal(tx.Context(), s, in.OrderID, in.Fiscal, in.Amount+0.00001 >= remaining, fiscalPayment{ID: id, Items: items, Amount: in.Amount})
	if err != nil {
		return result, err
	}
	// Read the result before committing so a failed projection cannot leave a
	// persisted charge behind while the client receives a retryable error.
	item, err := a.repo.Payment(tx.Context(), s, id)
	if err != nil {
		return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos verificar el detalle del cobro.")
	}
	if confirm != nil {
		if err := confirm(tx.Context(), id); err != nil {
			return result, err
		}
	}
	item.FiscalDocument = fiscal
	if err := tx.CommitResult(ctx, item); err != nil {
		return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos confirmar el cobro.")
	}
	if closed {
		_ = a.audit.Record(ctx, s, "order.completed", "order", in.OrderID)
	}
	a.dispatchFiscal(fiscal)
	return item, nil

}

// requirePlatformMethod une cada pedido con su forma de pago: lo pagado en la app
// solo se registra con el medio de plataforma, y ese medio no sirve para otro pedido.
func (a *Payments) requirePlatformMethod(ctx context.Context, s scope, orderID, method string) (domain.ExternalOrderTerms, error) {
	terms, err := a.repo.ExternalOrderTerms(ctx, s, orderID)
	if err != nil {
		return terms, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos validar cómo se pagó el pedido.")
	}
	if terms.PlatformPaid && method != domain.PlatformPaymentMethod {
		return terms, paymentFailure(apperror.Conflict, "order_paid_on_platform", "El cliente ya pagó este pedido en la app. No lo cobres en caja.")
	}
	if !terms.PlatformPaid && method == domain.PlatformPaymentMethod {
		return terms, paymentFailure(apperror.Invalid, "invalid_payment_method", "Selecciona un medio de pago activo.")
	}
	if terms.PlatformPaid {
		if err := a.repo.EnsurePlatformMethod(ctx, s); err != nil {
			return terms, paymentFailure(apperror.Unavailable, "payment_methods_unavailable", "No pudimos preparar el pago de la plataforma.")
		}
	}
	return terms, nil
}

// externalFullPayment: la plataforma o su repartidor pagan el pedido en un solo cobro.
func externalFullPayment() error {
	return paymentFailure(apperror.Conflict, "external_order_full_payment", "Los pedidos de plataformas de delivery se cobran completos, no en partes.")
}
func (a *Payments) Refund(ctx context.Context, s scope, id string, in domain.RefundInput) error {
	if in.Amount <= 0 {
		return paymentFailure(apperror.Invalid, "invalid_refund", "Ingresa un monto válido para la devolución.")
	}
	in.Reason = strings.TrimSpace(in.Reason)
	in.Note = strings.TrimSpace(in.Note)
	if in.Reason == "" || len(in.Reason) > 120 || len(in.Note) > 240 {
		return paymentFailure(apperror.Invalid, "invalid_refund", "Indica el motivo de la devolución.")
	}

	tx, err := idempotency.Begin[struct{}](ctx, a.work, s, "billing.payments.refund:"+id, in)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return nil
	}

	shiftID, err := a.repo.CurrentShift(tx.Context(), s)
	if errors.Is(err, ErrNotFound) {
		return paymentFailure(apperror.Conflict, "cash_shift_required", "Debes estar asignado a un turno de caja abierto para devolver un pago.")
	}
	if err != nil {
		return paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos validar tu turno de caja.")
	}

	var affectsCash bool
	var orderCode, orderStatus string
	var completed, salon bool
	var amount, refunded float64
	err = func() error {
		var err error
		affectsCash, orderCode, orderStatus, amount, completed, salon, refunded, err = a.repo.LockRefundPayment(tx.Context(), s, id)
		return err
	}()
	if errors.Is(err, ErrNotFound) {
		return paymentFailure(apperror.NotFound, "payment_not_found", "El pago no existe en este local.")
	}
	if err != nil {
		return paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos validar el pago.")
	}
	if completed || (orderStatus == "entregado" && !salon) || orderStatus == "cancelado" {
		return paymentFailure(apperror.Conflict, "closed_order_refund_requires_void", "El pedido ya está cerrado. Usa un flujo de anulación o devolución posterior al cierre para no reabrir su saldo operativo.")
	}
	if in.Amount > amount-refunded+0.00001 {
		return paymentFailure(apperror.Conflict, "refund_exceeds_payment", "La devolución supera el saldo disponible del pago.")
	}
	if original, err := a.repo.Payment(tx.Context(), s, id); err != nil {
		return paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos validar el detalle del pago.")
	} else if len(original.Items) > 0 {
		if original.FiscalDocument != nil && original.FiscalDocument.Status != "REJECTED" && original.FiscalDocument.Status != "CANCELLED" {
			return paymentFailure(apperror.Conflict, "fiscal_payment_requires_credit_note", "Este cobro tiene un comprobante electrónico. Requiere una nota de crédito antes de devolverlo.")
		}
		if math.Abs(in.Amount-(amount-refunded)) > 0.00001 {
			return paymentFailure(apperror.Conflict, "item_payment_refund_requires_full", "Devuelve el cobro completo para liberar sus productos sin cambiar las cantidades de otros pagos.")
		}
	}
	if affectsCash {
		expected, err := a.repo.ExpectedCash(tx.Context(), s, shiftID)
		if err != nil {
			return paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos validar el efectivo disponible.")
		}
		if in.Amount > expected+0.00001 {
			return paymentFailure(apperror.Conflict, "refund_exceeds_expected", "La devolución supera el efectivo esperado del turno.")
		}
	}

	var refundID string
	err = func() error {
		var err error
		refundID, err = a.repo.CreateRefund(tx.Context(), s, id, in, shiftID)
		return err
	}()
	if err != nil {
		return paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos registrar la devolución.")
	}

	if affectsCash {
		if _, err := a.repo.RefundMovement(tx.Context(), s, in, shiftID, refundID, orderCode); err != nil {
			return paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos reflejar la devolución en caja.")
		}
	}
	if err := tx.CommitResult(ctx, struct{}{}); err != nil {
		return paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos confirmar la devolución.")
	}
	return nil

}
func (a *Payments) CreateBatch(ctx context.Context, s scope, in domain.PaymentBatchInput) (map[string]any, error) {
	var result map[string]any
	if strings.TrimSpace(in.OrderID) == "" || len(in.Payments) == 0 {
		return result, paymentFailure(apperror.Invalid, "invalid_payment", "Revisa los datos del cobro.")
	}
	in.OrderID = strings.TrimSpace(in.OrderID)
	totalBatch := 0.0
	for i := range in.Payments {
		p := &in.Payments[i]
		p.Method = strings.TrimSpace(p.Method)
		p.Reference = strings.TrimSpace(p.Reference)
		if p.Amount <= 0 || p.Method == "" {
			return result, paymentFailure(apperror.Invalid, "invalid_payment", "Todos los medios de pago deben tener método y monto válidos.")
		}
		if len(p.Reference) > 120 {
			return result, paymentFailure(apperror.Invalid, "invalid_payment", "La referencia no puede superar 120 caracteres.")
		}
		totalBatch += p.Amount
	}
	tx, err := idempotency.Begin[map[string]any](ctx, a.work, s, "billing.payments.batch", in)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}

	methodDefs := map[string]domain.PaymentMethodView{}
	for _, p := range in.Payments {
		if _, ok := methodDefs[p.Method]; ok {
			continue
		}
		methodDef, lookupErr := a.methods.Find(tx.Context(), s.OrganizationID, p.Method, "sales")
		if errors.Is(lookupErr, ErrNotFound) {
			return result, paymentFailure(apperror.Invalid, "invalid_payment_method", "Uno de los medios de pago no está activo para ventas.")
		}
		if lookupErr != nil {
			return result, paymentFailure(apperror.Unavailable, "payment_methods_unavailable", "No pudimos validar los medios de pago.")
		}
		methodDefs[p.Method] = methodDef
	}

	shiftID, err := a.collectionPaymentShift(tx.Context(), s, in.ShiftID)
	if err != nil {
		return result, err
	}

	var orderCode, status, channel string
	var completed, billClosed bool
	var orderTotal, paid float64
	err = func() error {
		var err error
		orderCode, status, orderTotal, completed, channel, billClosed, err = a.repo.LockBatchOrder(tx.Context(), s, in)
		return err
	}()
	if errors.Is(err, ErrNotFound) {
		return result, paymentFailure(apperror.NotFound, "order_not_found", "El pedido no existe en este local.")
	}
	if err != nil {
		return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos validar el pedido.")
	}
	if err := a.requireCollectionOrder(tx.Context(), s, in.OrderID); err != nil {
		return result, err
	}
	// El medio de plataforma no está en el catálogo, así que un lote nunca lo trae:
	// basta con impedir que se cobre de nuevo un pedido ya pagado en la app.
	terms, err := a.requirePlatformMethod(tx.Context(), s, in.OrderID, "")
	if err != nil {
		return result, err
	}
	if err = func() error { var err error; paid, err = a.repo.BatchPaid(tx.Context(), s, in); return err }(); err != nil {
		return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos validar el saldo pendiente.")
	}
	salon := channel == "salon"
	if !domain.PaymentReady(channel, status, completed, billClosed) {
		return result, paymentFailure(apperror.Conflict, "order_not_ready_for_payment", "Cierra la cuenta de la mesa antes de cobrar. El pedido debe seguir abierto.")
	}
	remaining := math.Max(0, orderTotal-paid)
	if salon {
		if err := a.orders.RequireDelivered(tx.Context(), s, in.OrderID, status); err != nil {
			return result, err
		}
	}
	if paid > 0 {
		history, err := a.repo.OrderPayments(tx.Context(), s, in.OrderID)
		if err != nil {
			return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos validar los productos cobrados.")
		}
		if hasItemPayments(history) {
			return result, paymentFailure(apperror.Conflict, "item_payment_batch_unavailable", "Esta cuenta se está pagando por productos. Selecciona los productos o cobra todo el saldo en un solo cobro.")
		}
	}
	if terms.External && totalBatch+0.00001 < remaining {
		return result, externalFullPayment()
	}
	if totalBatch > remaining+0.00001 {
		return result, paymentFailure(apperror.Conflict, "payment_exceeds_remaining", "El cobro supera el saldo pendiente del pedido.")
	}

	ids := make([]string, 0, len(in.Payments))
	for _, p := range in.Payments {
		var id string
		err = func() error {
			var err error
			id, err = a.repo.CreateBatchPayment(tx.Context(), s, in, shiftID, p)
			return err
		}()
		if err != nil {
			return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos registrar uno de los medios de pago.")
		}
		ids = append(ids, id)
		if p.Tip != nil {
			if a.tips == nil {
				return result, paymentFailure(apperror.Unavailable, "tips_unavailable", "La gestión de propinas no está disponible.")
			}
			if err = a.tips.RecordPayment(tx.Context(), s, in.OrderID, id, shiftID, p.Tip, methodDefs[p.Method].AffectsCash); err != nil {
				return result, err
			}
		}
		if methodDefs[p.Method].AffectsCash {
			if _, err = a.repo.BatchSaleMovement(tx.Context(), s, shiftID, id, p, orderCode); err != nil {
				return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos reflejar el cobro en caja.")
			}
		}
	}
	if err := a.assignPendingBenefitsToShift(tx.Context(), s, in.OrderID, shiftID); err != nil {
		return result, err
	}
	closed, err := a.orders.CompleteDeliveredAccount(tx.Context(), s, in.OrderID)
	if err != nil {
		return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos finalizar la cuenta del pedido.")
	}
	fiscal, err := a.requestFiscal(tx.Context(), s, in.OrderID, in.Fiscal, totalBatch+0.00001 >= remaining)
	if err != nil {
		return result, err
	}
	result = map[string]any{
		"fiscalDocument":  fiscal,
		"paymentIds":      ids,
		"paidNow":         strconv.FormatFloat(totalBatch, 'f', 2, 64),
		"remainingAmount": strconv.FormatFloat(math.Max(0, remaining-totalBatch), 'f', 2, 64),
		"paymentStatus":   domain.PaymentStatus(orderTotal, paid+totalBatch),
	}
	if err = tx.CommitResult(ctx, result); err != nil {
		return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos confirmar el cobro.")
	}
	if closed {
		_ = a.audit.Record(ctx, s, "order.completed", "order", in.OrderID)
	}
	a.dispatchFiscal(fiscal)
	return result, nil

}
func (a *Payments) List(ctx context.Context, s scope, f POSFilter) (POSPage, error) {
	var result POSPage
	collectionShift := collectionReadScope(ctx)
	f.CollectionShiftID = collectionShift
	q, from, to := strings.TrimSpace(f.Query), strings.TrimSpace(f.From), strings.TrimSpace(f.To)
	if !validPOSDates(from, to) || strings.HasPrefix(from, "0000-") || strings.HasPrefix(to, "0000-") {
		return result, paymentFailure(apperror.Invalid, "invalid_order_date_filter", "Ingresa fechas válidas con el formato AAAA-MM-DD.")
	}
	if from != "" && to != "" && from > to {
		return result, paymentFailure(apperror.Invalid, "invalid_order_date_filter", "La fecha final no puede ser anterior a la inicial.")
	}
	status := strings.TrimSpace(f.Status)
	if status == "" {
		status = "unpaid"
	}
	if status != "unpaid" && status != "pending" && status != "partial" && status != "paid" && status != "all" {
		return result, paymentFailure(apperror.Invalid, "invalid_payment_status", "El estado de cobro no es válido.")
	}

	f.Query = q
	f.From = from
	f.To = to
	f.Status = status
	f.Channel = strings.TrimSpace(f.Channel)
	if f.Channel != "" {
		valid := false
		for _, option := range ordercontracts.Channels {
			valid = valid || option["value"] == f.Channel
		}
		if !valid {
			return result, paymentFailure(apperror.Invalid, "invalid_order_channel", "El canal no es válido.")
		}
	}
	out, err := a.repo.POSOrders(ctx, s, f)
	if err != nil {
		return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos cargar los pedidos por cobrar.")
	}
	out.ChannelOptions = ordercontracts.Channels
	return out, nil
}
func (a *Payments) Get(ctx context.Context, s scope, id string) (POSOrderDetail, error) {
	tx, err := a.work.Begin(ctx, unitofwork.Options{ReadOnly: true, RepeatableRead: true})
	if err != nil {
		return POSOrderDetail{}, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos cargar la cuenta.")
	}
	defer tx.Rollback(ctx)
	out, err := a.get(tx.Context(), s, id)
	if err != nil {
		return out, err
	}
	if err := tx.Commit(ctx); err != nil {
		return POSOrderDetail{}, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos confirmar la lectura de la cuenta.")
	}
	return out, nil
}
func (a *Payments) get(ctx context.Context, s scope, id string) (POSOrderDetail, error) {
	var result POSOrderDetail
	collectionShift := collectionReadScope(ctx)
	if collectionShift != "" {
		visible, err := a.repo.CollectionOrderVisible(ctx, s, id, collectionShift)
		if err != nil {
			return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos validar el pedido.")
		}
		if !visible {
			return result, paymentFailure(apperror.NotFound, "order_not_found", "El pedido no está disponible para este turno.")
		}
	}
	o, err := a.orders.PaymentOrder(ctx, s, id)
	if err != nil {
		return result, err
	}
	benefits := []domain.AppliedBenefit{}
	if a.benefits != nil {
		benefits, err = a.benefits.repo.Applied(ctx, s, id)
		if err != nil {
			return result, err
		}
	}
	payments, err := a.repo.OrderPayments(ctx, s, o.ID)
	if err != nil {
		return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos cargar los pagos del pedido.")
	}
	paid := 0.0
	for _, p := range payments {
		value, _ := strconv.ParseFloat(p.NetAmount, 64)
		paid += value
	}
	total, _ := strconv.ParseFloat(o.Total, 64)
	payable, itemIssue := payableOrderItems(o, payments, benefits)
	itemized := hasItemPayments(payments)
	if collectionShift != "" {
		visible := make([]domain.PaymentView, 0, len(payments))
		for _, payment := range payments {
			if payment.ShiftID == collectionShift {
				visible = append(visible, payment)
			}
		}
		payments = visible
	}
	remaining := math.Max(0, total-paid)
	var identity domain.PaymentReceiptContext
	err = func() error { var err error; identity, err = a.repo.ReceiptContext(ctx, s); return err }()
	if err != nil {
		return result, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos cargar los datos del restaurante.")
	}
	out := POSOrderDetail{
		Benefits:     benefits,
		PayableItems: payable, ItemPaymentIssue: itemIssue, HasItemPayments: itemized,
		ReceiptContext:  identity,
		Order:           o,
		PaidAmount:      strconv.FormatFloat(paid, 'f', 2, 64),
		RemainingAmount: strconv.FormatFloat(remaining, 'f', 2, 64),
		PaymentStatus:   domain.PaymentStatus(total, paid),
		Payments:        payments,
		Deposits:        []domain.DepositOption{},
	}
	if out.ReceiptSummary, err = a.receiptSummary(ctx, s, o, payments, identity); err != nil {
		return result, err
	}
	for i := range out.Payments {
		if len(out.Payments[i].Items) > 0 {
			out.Payments[i].ReceiptSummary = itemReceiptSummary(out.ReceiptSummary, identity, out.Payments[i])
		}
	}
	if remaining > 0.00001 {
		out.Deposits = a.depositOptions(ctx, s, o.ID)
	}
	if out.FiscalDocument, err = a.orderFiscalDocument(ctx, s, o.ID); err != nil {
		return result, err
	}
	if a.tips != nil {
		policy, e := a.tips.Policy(ctx, s, false)
		if e != nil {
			return result, e
		}
		out.TipPolicy = &policy
		out.Tip, err = a.tips.repo.TipForOrder(ctx, s, id)
		if err != nil {
			return result, paymentFailure(apperror.Unavailable, "tips_unavailable", "No pudimos cargar la propina de la cuenta.")
		}
	}
	return out, nil

}

// receiptSummary prepares the sales note. The tax is the one in force on the
// sale date (latest payment, else the order) in the location's timezone; if it
// cannot be resolved the note prints without the breakdown instead of failing.
func (a *Payments) receiptSummary(ctx context.Context, s scope, o ordercontracts.Order, payments []domain.PaymentView, identity domain.PaymentReceiptContext) (domain.PaymentReceiptSummary, error) {
	var out domain.PaymentReceiptSummary
	var err error
	out.CustomerDocumentType, out.CustomerDocumentNumber, err = a.repo.CustomerDocument(ctx, s, o.CustomerID)
	if err != nil {
		return out, paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos cargar los datos del cliente.")
	}
	out.AmountInWords = einvoicing.AmountInWords(identity.Country, o.Total, identity.Currency)
	for _, item := range o.Items {
		if item.FreeQty != "" && item.FreeQty != "0" && item.FreeQty != "0.00" {
			return out, nil
		}
	}
	if a.taxes == nil || identity.FiscalProfileID == "" {
		return out, nil
	}
	tax, err := a.taxes.EffectiveTax(ctx, s, identity.FiscalProfileID, saleDate(o.CreatedAt, payments, identity.Timezone))
	if err != nil || len(tax.Components) == 0 {
		return out, nil
	}
	net, amount, ok := domain.SplitIncludedTax(o.Total, tax.TotalRate)
	if !ok {
		return out, nil
	}
	out.TaxName, out.TaxRate, out.NetAmount, out.TaxAmount = tax.Components[0].Name, tax.TotalRate, net, amount
	return out, nil
}

// saleDate is the business date (YYYY-MM-DD) of the latest payment, or of the
// order when it has none; empty lets the resolver use today.
func saleDate(orderCreatedAt string, payments []domain.PaymentView, timezone string) string {
	at, err := time.Parse(time.RFC3339, orderCreatedAt)
	for _, p := range payments {
		if paid, e := time.Parse(time.RFC3339, p.CreatedAt); e == nil && (err != nil || paid.After(at)) {
			at, err = paid, nil
		}
	}
	if err != nil {
		return ""
	}
	if zone, err := time.LoadLocation(timezone); err == nil {
		at = at.In(zone)
	}
	return at.Format("2006-01-02")
}
