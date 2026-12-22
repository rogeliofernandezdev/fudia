package application

import (
	"context"
	"errors"
	"math/big"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
	identitycontracts "github.com/foods-platform/foods-backend/internal/modules/identity/contracts"
	orders "github.com/foods-platform/foods-backend/internal/modules/orders/contracts"
	thirdparties "github.com/foods-platform/foods-backend/internal/modules/thirdparties/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type BenefitWorkspace struct {
	Groups    []domain.BenefitGroup        `json:"groups"`
	Members   []domain.BenefitMember       `json:"members"`
	Subjects  []domain.BenefitMember       `json:"subjects"`
	Externals []domain.ExternalBeneficiary `json:"externals"`
	Reasons   []domain.BenefitReason       `json:"reasons"`
	History   []BenefitEvent               `json:"history"`
}
type BenefitEvent struct {
	Action    string `json:"action"`
	Name      string `json:"name"`
	Actor     string `json:"actor"`
	CreatedAt string `json:"createdAt"`
	Before    any    `json:"before"`
	After     any    `json:"after"`
}
type BenefitRepository interface {
	Workspace(context.Context, scope, bool, bool) (BenefitWorkspace, error)
	SaveGroup(context.Context, scope, string, domain.BenefitGroupInput) (domain.BenefitGroup, error)
	SaveMember(context.Context, scope, domain.BenefitMemberInput) (string, error)
	SaveMembers(context.Context, scope, string, []domain.BenefitMemberChange) (int, error)
	EligibleMember(context.Context, scope, string) (domain.BenefitMember, error)
	SourceLines(context.Context, scope, string) ([]domain.BenefitSourceLine, error)
	Applied(context.Context, scope, string) ([]domain.AppliedBenefit, error)
	LockedOrderHasFinancials(context.Context, scope, string) (bool, error)
	Reason(context.Context, string) (string, error)
	InsertBenefit(context.Context, scope, string, domain.BenefitInput, domain.BenefitMember, domain.BenefitCalculation, string, string) (string, error)
	AssignPendingBenefitsToShift(context.Context, scope, string, string) error
	VoidBenefit(context.Context, scope, string, string, string) error
	Totals(context.Context, scope, string) (string, string, error)
	Report(context.Context, scope, string, string) (any, error)
}
type BenefitOrderLedger interface {
	SetBenefitTotalsInTx(context.Context, scope, string, string, string) error
	CloseCourtesyInTx(context.Context, scope, string) error
}
type Benefits struct {
	directory   thirdparties.LegacyDirectory
	supervisors identitycontracts.SupervisorAuthorizer
	repo        BenefitRepository
	payments    *Payments
	orders      BenefitOrderLedger
	work        unitofwork.Manager
	auth        PermissionAuthorizer
}

func NewBenefits(repo BenefitRepository, payments *Payments, orders BenefitOrderLedger, work unitofwork.Manager, auth PermissionAuthorizer) *Benefits {
	b := &Benefits{repo: repo, payments: payments, orders: orders, work: work, auth: auth}
	if sup, ok := auth.(identitycontracts.SupervisorAuthorizer); ok {
		b.supervisors = sup
	}
	payments.benefits = b
	return b
}
func (a *Benefits) WithSupervisorAuthorizer(sup identitycontracts.SupervisorAuthorizer) *Benefits {
	a.supervisors = sup
	return a
}
func (a *Benefits) WithExternalDirectory(directory thirdparties.LegacyDirectory) *Benefits {
	a.directory = directory
	return a
}
func (a *Benefits) RegisterExternal(ctx context.Context, s scope, in thirdparties.LegacyInput) (map[string]string, error) {
	if err := a.permit(ctx, s, "benefits.associate"); err != nil {
		return nil, err
	}
	if a.directory == nil {
		return nil, benefitError("El directorio de empresas externas no está disponible.")
	}
	tx, err := idempotency.Begin[map[string]string](ctx, a.work, s, "benefits.external", in)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	id, err := a.directory.SaveLegacyInTx(tx.Context(), s, "", in)
	if err != nil {
		return nil, err
	}
	out := map[string]string{"id": id}
	return out, tx.CommitResult(ctx, out)
}
func (a *Benefits) UpdateExternal(ctx context.Context, s scope, id string, in thirdparties.LegacyInput) (map[string]string, error) {
	if err := a.permit(ctx, s, "benefits.associate"); err != nil {
		return nil, err
	}
	if a.directory == nil {
		return nil, benefitError("El directorio de empresas externas no está disponible.")
	}
	tx, err := idempotency.Begin[map[string]string](ctx, a.work, s, "benefits.external:"+id, in)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	saved, err := a.directory.SaveLegacyInTx(tx.Context(), s, id, in)
	if err != nil {
		return nil, err
	}
	out := map[string]string{"id": saved}
	return out, tx.CommitResult(ctx, out)
}
func benefitError(message string) error {
	return paymentFailure(apperror.Conflict, "benefit_changed", message)
}
func (a *Benefits) permit(ctx context.Context, s scope, p string) error {
	if a.auth == nil {
		return paymentFailure(apperror.Forbidden, "forbidden", "No tienes permiso para gestionar beneficios.")
	}
	return a.auth.Authorize(ctx, s, p)
}

// temporaryCollector devuelve true solo cuando el usuario es colaborador temporal
// asignado a un turno abierto (sin cash.manage): habilita Beneficios en el cobro
// de sus propias mesas sin ampliar permisos permanentes ni administrativos.
func (a *Benefits) temporaryCollector(ctx context.Context, s scope) (bool, error) {
	if a.payments == nil {
		return false, nil
	}
	if a.auth != nil {
		err := a.auth.Authorize(ctx, s, "cash.manage")
		if err == nil {
			return false, nil
		}
		if !forbiddenPermission(err) {
			return false, err
		}
	}
	return a.payments.CanCollect(ctx, s)
}

func (a *Benefits) permitCheckoutBenefit(ctx context.Context, s scope, p string) error {
	err := a.permit(ctx, s, p)
	if err == nil {
		return nil
	}
	if !forbiddenPermission(err) {
		return err
	}
	temp, tempErr := a.temporaryCollector(ctx, s)
	if tempErr != nil {
		return tempErr
	}
	if temp {
		return nil
	}
	return err
}

func (a *Benefits) Workspace(ctx context.Context, s scope, includeExternalDirectory bool) (BenefitWorkspace, error) {
	admin := a.permit(ctx, s, "benefits.associate") == nil || a.permit(ctx, s, "benefits.manage") == nil
	if !admin && a.permit(ctx, s, "benefits.read") != nil && a.permit(ctx, s, "benefits.discount") != nil && a.permit(ctx, s, "benefits.courtesy") != nil {
		temp, tempErr := a.temporaryCollector(ctx, s)
		if tempErr != nil {
			return BenefitWorkspace{}, tempErr
		}
		if !temp {
			return BenefitWorkspace{}, a.permit(ctx, s, "benefits.read")
		}
		includeExternalDirectory = false
	}
	tx, err := a.work.Begin(ctx, unitofwork.Options{ReadOnly: true, RepeatableRead: true})
	if err != nil {
		return BenefitWorkspace{}, err
	}
	defer tx.Rollback(ctx)
	out, err := a.repo.Workspace(tx.Context(), s, admin, includeExternalDirectory)
	if err != nil {
		return out, err
	}
	return out, tx.Commit(ctx)
}
func (a *Benefits) Group(ctx context.Context, s scope, id string, in domain.BenefitGroupInput) (domain.BenefitGroup, error) {
	if err := a.permit(ctx, s, "benefits.manage"); err != nil {
		return domain.BenefitGroup{}, err
	}
	in, err := domain.NormalizeBenefitGroup(in)
	if err != nil {
		return domain.BenefitGroup{}, paymentFailure(apperror.Invalid, "invalid_benefit_group", "Ingresa un nombre y un porcentaje de 0 a 100 con hasta dos decimales.")
	}
	tx, err := idempotency.Begin[domain.BenefitGroup](ctx, a.work, s, "benefits.group:"+id, in)
	if err != nil {
		return domain.BenefitGroup{}, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	out, err := a.repo.SaveGroup(tx.Context(), s, id, in)
	if err != nil {
		return out, err
	}
	return out, tx.CommitResult(ctx, out)
}
func (a *Benefits) Member(ctx context.Context, s scope, in domain.BenefitMemberInput) (map[string]string, error) {
	if err := a.permit(ctx, s, "benefits.associate"); err != nil {
		return nil, err
	}
	if (in.Kind != "staff" && in.Kind != "supplier" && in.Kind != "external") || in.SubjectID == "" || in.GroupID == "" {
		return nil, paymentFailure(apperror.Invalid, "invalid_benefit_member", "Selecciona un integrante o una empresa externa y su grupo.")
	}
	tx, err := idempotency.Begin[map[string]string](ctx, a.work, s, "benefits.member", in)
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	id, err := a.repo.SaveMember(tx.Context(), s, in)
	if err != nil {
		return nil, err
	}
	out := map[string]string{"id": id}
	return out, tx.CommitResult(ctx, out)
}

// Every write and preview shares the same order lock and authoritative inputs.
// Revisions also detect edits made while the benefit dialog is open.
func (a *Benefits) prepare(ctx context.Context, s scope, id string, in domain.BenefitInput, enforceAuth bool) (orders.Order, domain.BenefitMember, domain.BenefitCalculation, string, string, bool, error) {
	var o orders.Order
	var member domain.BenefitMember
	var calculation domain.BenefitCalculation
	if in.Kind != "discount" && in.Kind != "courtesy" {
		return o, member, calculation, "", "", false, benefitError("Selecciona un tipo de beneficio válido.")
	}
	permission := "benefits.discount"
	if in.Kind == "courtesy" {
		permission = "benefits.courtesy"
	}
	if err := a.permitCheckoutBenefit(ctx, s, permission); err != nil {
		return o, member, calculation, "", "", false, err
	}
	if err := a.payments.AuthorizeCollection(ctx, s); err != nil {
		return o, member, calculation, "", "", false, err
	}
	if _, _, _, _, _, _, err := a.payments.repo.LockPaymentOrder(ctx, s, domain.PaymentInput{OrderID: id}); err != nil {
		return o, member, calculation, "", "", false, benefitError("El pedido no está disponible en este local.")
	}
	o, err := a.payments.orders.PaymentOrder(ctx, s, id)
	if err != nil {
		return o, member, calculation, "", "", false, err
	}
	if o.ExternalOrderID != "" {
		return o, member, calculation, "", "", false, benefitError("Los pedidos de plataformas de delivery no admiten descuentos ni cortesías.")
	}
	if in.Version == "" || in.Version != o.Version {
		return o, member, calculation, "", "", false, benefitError("El pedido cambió. Revisa sus cantidades antes de confirmar.")
	}
	if !domain.PaymentReady(o.Channel, o.Status, o.CompletedAt != "", o.BillClosedAt != "") {
		return o, member, calculation, "", "", false, benefitError("El pedido debe estar listo para cobrar y seguir abierto.")
	}
	if err := a.payments.requireCollectionOrder(ctx, s, id); err != nil {
		return o, member, calculation, "", "", false, err
	}
	financial, err := a.repo.LockedOrderHasFinancials(ctx, s, id)
	if err != nil {
		return o, member, calculation, "", "", false, err
	}
	if financial {
		return o, member, calculation, "", "", false, benefitError("Aplica los beneficios antes del primer cobro o comprobante de la cuenta.")
	}
	reason := ""
	percentage := "100"
	if in.Kind == "discount" {
		member, err = a.repo.EligibleMember(ctx, s, in.MemberID)
		if err != nil {
			return o, member, calculation, "", "", false, err
		}
		percentage = member.Percentage
		if in.GroupVersion == "" || in.GroupVersion != member.GroupVersion {
			return o, member, calculation, "", "", false, benefitError("El grupo de descuento cambió. Revisa su porcentaje vigente antes de confirmar.")
		}
		if member.Kind == "supplier" && !in.CredentialVerified {
			return o, member, calculation, "", "", false, benefitError("Confirma que revisaste la credencial de la empresa externa.")
		}
	} else {
		reason, err = a.repo.Reason(ctx, in.ReasonID)
		if err != nil {
			return o, member, calculation, "", "", false, err
		}
	}
	authorizedBy := ""
	requiresAuth := false
	if percentage == "100.00" || in.Kind == "courtesy" {
		if a.permit(ctx, s, "benefits.authorize") == nil {
			authorizedBy = s.UserID
		} else {
			requiresAuth = true
			if enforceAuth {
				if in.Supervisor == nil || a.supervisors == nil {
					return o, member, calculation, "", "", true, paymentFailure(apperror.Forbidden, "supervisor_authorization_required", "Se requiere autorización de un supervisor con permiso para aplicar esta cortesía o descuento total.")
				}
				supID, supErr := a.supervisors.AuthorizeSupervisor(ctx, s, in.Supervisor.Email, in.Supervisor.Password, "benefits.authorize")
				if supErr != nil {
					var failure *apperror.Error
					if errors.As(supErr, &failure) && failure.Code == "invalid_supervisor_credentials" {
						supErr = paymentFailure(apperror.Invalid, failure.Code, failure.Message)
					}
					return o, member, calculation, "", "", true, supErr
				}
				authorizedBy = supID
			}
		}
	}
	if len(strings.TrimSpace(in.Notes)) > 500 {
		return o, member, calculation, "", "", requiresAuth, benefitError("Las observaciones admiten hasta 500 caracteres.")
	}
	lines, err := a.repo.SourceLines(ctx, s, id)
	if err != nil {
		return o, member, calculation, "", "", requiresAuth, err
	}
	calculation, err = domain.CalculateBenefit(lines, in, percentage)
	if err != nil {
		return o, member, calculation, "", "", requiresAuth, benefitError("Revisa las cantidades: no pueden superar las unidades disponibles ni recibir beneficios acumulados.")
	}
	return o, member, calculation, reason, authorizedBy, requiresAuth, nil
}

type BenefitPreview struct {
	domain.BenefitCalculation
	Version               string               `json:"version"`
	Total                 string               `json:"total"`
	RequiresAuthorization bool                 `json:"requiresAuthorization"`
	PayableItems          []domain.PayableItem `json:"payableItems"`
	ItemPaymentIssue      string               `json:"itemPaymentIssue,omitempty"`
}

func (a *Benefits) Preview(ctx context.Context, s scope, id string, in domain.BenefitInput) (BenefitPreview, error) {
	tx, err := a.work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		return BenefitPreview{}, err
	}
	defer tx.Rollback(ctx)
	o, member, calc, _, _, requiresAuth, err := a.prepare(tx.Context(), s, id, in, in.Supervisor != nil)
	if err != nil {
		return BenefitPreview{}, err
	}
	applied, err := a.repo.Applied(tx.Context(), s, id)
	if err != nil {
		return BenefitPreview{}, err
	}
	o.Total = totalAfterBenefit(o.Total, calc.Amount)
	payable, issue := payableOrderItems(o, nil, append(applied, domain.AppliedBenefit{
		Kind: in.Kind, Percentage: member.Percentage, Lines: calc.Lines,
	}))
	return BenefitPreview{
		BenefitCalculation:    calc,
		Version:               o.Version,
		Total:                 o.Total,
		RequiresAuthorization: requiresAuth,
		PayableItems:          payable,
		ItemPaymentIssue:      issue,
	}, nil
}

func totalAfterBenefit(total, amount string) string {
	gross, _ := new(big.Rat).SetString(total)
	adjustment, _ := new(big.Rat).SetString(amount)
	return new(big.Rat).Sub(gross, adjustment).FloatString(2)
}

func benefitIdempotencyInput(in domain.BenefitInput) domain.BenefitInput {
	if in.Supervisor != nil {
		in.Supervisor = &domain.SupervisorCredentials{Email: strings.ToLower(strings.TrimSpace(in.Supervisor.Email))}
	}
	return in
}

func (a *Benefits) insertInTx(ctx context.Context, s scope, id string, in domain.BenefitInput) error {
	o, member, calc, reason, authorizedBy, _, err := a.prepare(ctx, s, id, in, true)
	if err != nil {
		return err
	}
	if in.ExpectedTotal != "" && in.ExpectedTotal != totalAfterBenefit(o.Total, calc.Amount) {
		return benefitError("El importe del beneficio cambió. Revisa el saldo antes de cobrar.")
	}
	_, err = a.repo.InsertBenefit(ctx, s, id, in, member, calc, reason, authorizedBy)
	return err
}

func (a *Benefits) Apply(ctx context.Context, s scope, id string, in domain.BenefitInput) (POSOrderDetail, error) {
	permission := "benefits.discount"
	if in.Kind == "courtesy" {
		permission = "benefits.courtesy"
	}
	if err := a.permitCheckoutBenefit(ctx, s, permission); err != nil {
		return POSOrderDetail{}, err
	}
	if idempotency.Key(ctx) == "" {
		return POSOrderDetail{}, paymentFailure(apperror.Invalid, "idempotency_required", "Reintenta la operación con su clave de confirmación.")
	}
	// Never include supervisor password in the idempotency payload hash.
	tx, err := idempotency.Begin[POSOrderDetail](ctx, a.work, s, "benefits.apply:"+id, benefitIdempotencyInput(in))
	if err != nil {
		return POSOrderDetail{}, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	in.ShiftID, err = a.payments.resolveCollectionShift(tx.Context(), s, in.ShiftID, in.ExpectedTotal == "0.00")
	if err != nil {
		return POSOrderDetail{}, err
	}
	if err = a.insertInTx(tx.Context(), s, id, in); err != nil {
		return POSOrderDetail{}, err
	}
	out, err := a.updateTotals(tx.Context(), s, id)
	if err != nil {
		return out, err
	}
	return out, tx.CommitResult(ctx, out)
}
func (a *Benefits) Void(ctx context.Context, s scope, id, benefitID, version, reason string) (POSOrderDetail, error) {
	if err := a.permit(ctx, s, "benefits.void"); err != nil {
		return POSOrderDetail{}, err
	}
	if len(strings.TrimSpace(reason)) < 4 || len(reason) > 500 {
		return POSOrderDetail{}, benefitError("Indica el motivo de anulación (4 a 500 caracteres).")
	}
	if idempotency.Key(ctx) == "" {
		return POSOrderDetail{}, paymentFailure(apperror.Invalid, "idempotency_required", "Reintenta con la misma clave de confirmación.")
	}
	input := struct{ BenefitID, Version, Reason string }{benefitID, version, reason}
	tx, err := idempotency.Begin[POSOrderDetail](ctx, a.work, s, "benefits.void:"+id, input)
	if err != nil {
		return POSOrderDetail{}, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	if err = a.payments.AuthorizeCollection(tx.Context(), s); err != nil {
		return POSOrderDetail{}, err
	}
	if _, _, _, _, _, _, err = a.payments.repo.LockPaymentOrder(tx.Context(), s, domain.PaymentInput{OrderID: id}); err != nil {
		return POSOrderDetail{}, err
	}
	o, err := a.payments.orders.PaymentOrder(tx.Context(), s, id)
	if err != nil {
		return POSOrderDetail{}, err
	}
	if o.Version != version || o.CompletedAt != "" || o.Status == "cancelado" {
		return POSOrderDetail{}, benefitError("El pedido cambió o ya está finalizado.")
	}
	if err = a.payments.requireCollectionOrder(tx.Context(), s, id); err != nil {
		return POSOrderDetail{}, err
	}
	has, err := a.repo.LockedOrderHasFinancials(tx.Context(), s, id)
	if err != nil {
		return POSOrderDetail{}, err
	}
	if has {
		return POSOrderDetail{}, benefitError("La cuenta ya tiene cobros o un comprobante y requiere un procedimiento de corrección.")
	}
	if err = a.repo.VoidBenefit(tx.Context(), s, id, benefitID, reason); err != nil {
		return POSOrderDetail{}, err
	}
	out, err := a.updateTotals(tx.Context(), s, id)
	if err != nil {
		return out, err
	}
	return out, tx.CommitResult(ctx, out)
}
func (a *Benefits) updateTotals(ctx context.Context, s scope, id string) (POSOrderDetail, error) {
	if err := a.setTotals(ctx, s, id); err != nil {
		return POSOrderDetail{}, err
	}
	out, err := a.payments.get(ctx, s, id)
	if err != nil {
		return out, err
	}
	if out.RemainingAmount == "0.00" {
		if err = a.orders.CloseCourtesyInTx(ctx, s, id); err != nil {
			return out, err
		}
		out, err = a.payments.get(ctx, s, id)
	}
	return out, err
}

func (a *Benefits) setTotals(ctx context.Context, s scope, id string) error {
	discount, courtesy, err := a.repo.Totals(ctx, s, id)
	if err != nil {
		return err
	}
	return a.orders.SetBenefitTotalsInTx(ctx, s, id, discount, courtesy)
}

func (a *Payments) assignPendingBenefitsToShift(ctx context.Context, s scope, orderID, shiftID string) error {
	if a.benefits == nil {
		return nil
	}
	if err := a.benefits.repo.AssignPendingBenefitsToShift(ctx, s, orderID, shiftID); err != nil {
		return paymentFailure(apperror.Unavailable, "payments_unavailable", "No pudimos vincular los beneficios del pedido a la caja.")
	}
	return nil
}

func (a *Benefits) Report(ctx context.Context, s scope, from, to string) (any, error) {
	if err := a.permit(ctx, s, "benefits.report"); err != nil {
		return nil, err
	}
	if from == "" || to == "" || !validPOSDates(from, to) || from > to {
		return nil, benefitError("Selecciona un período válido.")
	}
	tx, err := a.work.Begin(ctx, unitofwork.Options{ReadOnly: true, RepeatableRead: true})
	if err != nil {
		return nil, err
	}
	defer tx.Rollback(ctx)
	out, err := a.repo.Report(tx.Context(), s, from, to)
	if err != nil {
		return nil, err
	}
	return out, tx.Commit(ctx)
}
