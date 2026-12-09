package application

import (
	"context"
	attendance "github.com/foods-platform/foods-backend/internal/modules/attendance/contracts"
	notices "github.com/foods-platform/foods-backend/internal/modules/notifications/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
	"strings"
)

type PersonnelRequest struct {
	ID           string `json:"id"`
	PayableID    string `json:"payableId"`
	EmployeeName string `json:"employeeName"`
	Amount       int64  `json:"amount"`
	Method       string `json:"method"`
	Status       string `json:"status"`
	RequestedBy  string `json:"requestedBy"`
	DecidedBy    string `json:"decidedBy"`
	Reason       string `json:"reason"`
	At           string `json:"at"`
}
type PersonnelInput struct {
	PayableID     string `json:"payableId"`
	Amount        int64  `json:"amount"`
	PaymentMethod string `json:"paymentMethod"`
	RequestID     string `json:"requestId"`
	Action        string `json:"action"`
	EmployeeName  string `json:"-"`
	Concept       string `json:"-"`
}
type PersonnelRepository interface {
	Payments(context.Context, scope) ([]attendance.Payment, error)
	Requests(context.Context, scope) ([]PersonnelRequest, error)
	Paid(context.Context, scope, string) (int64, error)
	Request(context.Context, scope, PersonnelInput) (PersonnelRequest, error)
	LockRequest(context.Context, scope, string) (PersonnelRequest, error)
	Decide(context.Context, scope, string, string, string) error
	Record(context.Context, scope, string, PersonnelInput, string, string, bool) error
	PersonnelCategory(context.Context, scope) (string, error)
}
type Personnel struct {
	repo     PersonnelRepository
	ledger   attendance.Ledger
	cash     CashRepository
	expenses ExpenseRepository
	methods  ExpenseMethods
	work     unitofwork.Manager
	auth     PermissionAuthorizer
	notices  notices.Publisher
	access   interface {
		ModuleEntitled(context.Context, string, string) (bool, error)
	}
}

func NewPersonnel(r PersonnelRepository, l attendance.Ledger, c CashRepository, e ExpenseRepository, m ExpenseMethods, w unitofwork.Manager, a PermissionAuthorizer, n notices.Publisher) *Personnel {
	return &Personnel{repo: r, ledger: l, cash: c, expenses: e, methods: m, work: w, auth: a, notices: n}
}
func (a *Personnel) WithAccess(x interface {
	ModuleEntitled(context.Context, string, string) (bool, error)
}) *Personnel {
	a.access = x
	return a
}
func (a *Personnel) enabled(ctx context.Context, s scope) error {
	if a.access == nil {
		return paymentFailure(apperror.Unavailable, "personnel_unavailable", "No pudimos validar el acceso a Asistencias.")
	}
	on, err := a.access.ModuleEntitled(ctx, s.OrganizationID, "personal")
	if err != nil {
		return err
	}
	if !on {
		return paymentFailure(apperror.Forbidden, "attendance_disabled", "Asistencias no está habilitado para esta empresa.")
	}
	return nil
}

type PersonnelWorkspace struct {
	Items    []attendance.Balance `json:"items"`
	Requests []PersonnelRequest   `json:"requests"`
}

func (a *Personnel) AttendanceBalances(ctx context.Context, s scope) ([]attendance.Balance, error) {
	payables, err := a.ledger.Payables(ctx, s)
	if err != nil {
		return nil, err
	}
	payments, err := a.repo.Payments(ctx, s)
	if err != nil {
		return nil, err
	}
	out := []attendance.Balance{}
	for _, p := range payables {
		b := attendance.Balance{Payable: p, Payments: []attendance.Payment{}}
		for _, payment := range payments {
			if payment.PayableID == p.ID {
				b.Paid += payment.Amount
				b.Payments = append(b.Payments, payment)
			}
		}
		b.Pending = p.Amount - b.Paid
		out = append(out, b)
	}
	return out, nil
}
func (a *Personnel) Workspace(ctx context.Context, s scope) (PersonnelWorkspace, error) {
	var out PersonnelWorkspace
	if err := a.enabled(ctx, s); err != nil {
		return out, err
	}
	if err := a.auth.Authorize(ctx, s, "personnel.pay"); err != nil {
		if err = a.auth.Authorize(ctx, s, "personnel.approve"); err != nil {
			return out, err
		}
	}
	tx, err := a.work.Begin(ctx, unitofwork.Options{ReadOnly: true, RepeatableRead: true})
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	ctx = tx.Context()
	out.Items, err = a.AttendanceBalances(ctx, s)
	if err == nil {
		out.Requests, err = a.repo.Requests(ctx, s)
	}
	if err != nil {
		return out, err
	}
	return out, tx.Commit(ctx)
}
func (a *Personnel) Pay(ctx context.Context, s scope, shift string, in PersonnelInput) (PersonnelRequest, error) {
	var result PersonnelRequest
	if err := a.enabled(ctx, s); err != nil {
		return result, err
	}
	if err := a.auth.Authorize(ctx, s, "personnel.pay"); err != nil {
		return result, err
	}
	if in.Amount <= 0 || in.Amount > 100000000 || in.PaymentMethod == "" || (in.Action != "pay" && in.Action != "request") {
		return result, paymentFailure(apperror.Invalid, "invalid_personnel_payment", "Selecciona pendiente, importe y medio de pago válidos.")
	}
	tx, err := idempotency.Begin[PersonnelRequest](ctx, a.work, s, "billing.personnel:"+shift, in)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	ctx = tx.Context()
	p, err := a.ledger.LockPayable(ctx, s, in.PayableID)
	if err != nil {
		return result, err
	}
	if p.NeedsReview {
		return result, paymentFailure(apperror.Conflict, "personnel_requires_review", "La asistencia cambió. Revalida la remuneración antes de solicitar o confirmar un pago.")
	}
	paid, err := a.repo.Paid(ctx, s, p.ID)
	if err != nil {
		return result, err
	}
	if in.Amount > p.Amount-paid {
		return result, paymentFailure(apperror.Conflict, "personnel_exceeds_balance", "El abono supera el saldo pendiente.")
	}
	if p.RequireApproval == nil {
		return result, paymentFailure(apperror.Conflict, "personnel_policy_missing", "Configura si los pagos de personal requieren aprobación.")
	}
	status, err := a.cash.LockMovementShift(ctx, s, shift)
	if err != nil {
		return result, err
	}
	if status != "open" {
		return result, paymentFailure(apperror.Conflict, "cash_shift_closed", "El turno de caja está cerrado.")
	}
	if err = a.cash.RequireShiftAssignment(ctx, s, shift); err != nil {
		return result, paymentFailure(apperror.Forbidden, "cash_shift_not_assigned", "Debes estar asignado a esta caja abierta.")
	}
	method, err := a.methods.Find(ctx, s.OrganizationID, in.PaymentMethod, "expenses")
	if err != nil {
		return result, err
	}
	in.EmployeeName = p.EmployeeName
	in.Concept = "Pago de personal"
	if p.Kind == "eventual" {
		in.Concept = "Pago de jornal"
	}
	if in.Action == "request" {
		if !*p.RequireApproval {
			return result, paymentFailure(apperror.Conflict, "personnel_direct_payment", "La política permite pago directo; confirma el desembolso.")
		}
		result, err = a.repo.Request(ctx, s, in)
		if err != nil {
			return result, err
		}
		if a.notices != nil {
			if err = a.notices.Publish(ctx, s, notices.Notice{Kind: "personnel_approval", Audience: "personnel_approver", Title: "Pago de personal por aprobar", Detail: p.EmployeeName + " · " + p.From + " a " + p.To, DedupeKey: "personnel:" + result.ID}); err != nil {
				return result, err
			}
		}
		return result, tx.CommitResult(ctx, result)
	}
	if *p.RequireApproval {
		request, err := a.repo.LockRequest(ctx, s, in.RequestID)
		if err != nil {
			return result, err
		}
		if request.Status != "approved" || request.PayableID != p.ID || request.Amount != in.Amount || request.Method != in.PaymentMethod {
			return result, paymentFailure(apperror.Conflict, "personnel_approval_required", "El importe y medio deben coincidir con una solicitud aprobada.")
		}
	} else if in.RequestID != "" {
		return result, paymentFailure(apperror.Invalid, "invalid_personnel_request", "El pago directo no admite vincular otra solicitud.")
	}
	amount := float64(in.Amount) / 100
	cashShift, err := a.cash.Shift(ctx, s, shift)
	if err != nil {
		return result, err
	}
	description := "Pago de personal: " + p.EmployeeName + " · " + p.From
	if p.Kind == "eventual" {
		description = "Pago de jornal: " + p.EmployeeName + " · " + p.From
	}
	expenseID, movementID := "", ""
	if method.AffectsCash {
		expected, err := a.cash.ExpectedCash(ctx, s, shift)
		if err != nil {
			return result, err
		}
		if amount > expected {
			return result, paymentFailure(apperror.Conflict, "cash_expense_exceeds_expected", "El pago supera el efectivo disponible en caja.")
		}
	}
	if p.Kind == "habitual" {
		category, err := a.repo.PersonnelCategory(ctx, s)
		if err != nil {
			return result, err
		}
		if method.AffectsCash {
			movement, err := a.cash.CreateCashExpense(ctx, s, shift, in.PaymentMethod, personnelMovement(amount, description, category))
			if err != nil {
				return result, err
			}
			movementID = movement.ID
			if movement.SourceID != nil {
				expenseID = *movement.SourceID
			}
		} else {
			expenseID, err = a.expenses.Create(ctx, s, personnelExpense(amount, description, category, in.PaymentMethod, cashShift.BusinessDate))
			if err != nil {
				return result, err
			}
		}
	} else if method.AffectsCash {
		movement, err := a.cash.CreateMovement(ctx, s, shift, personnelMovement(amount, description, ""))
		if err != nil {
			return result, err
		}
		movementID = movement.ID
	}
	if err = a.repo.Record(ctx, s, shift, in, expenseID, movementID, method.AffectsCash); err != nil {
		return result, err
	}
	result = PersonnelRequest{PayableID: p.ID, EmployeeName: p.EmployeeName, Amount: in.Amount, Method: in.PaymentMethod, Status: "paid"}
	return result, tx.CommitResult(ctx, result)
}
func (a *Personnel) Decide(ctx context.Context, s scope, id, decision, reason string) error {
	if err := a.enabled(ctx, s); err != nil {
		return err
	}
	if err := a.auth.Authorize(ctx, s, "personnel.approve"); err != nil {
		return err
	}
	reason = strings.TrimSpace(reason)
	if (decision != "approved" && decision != "rejected") || len(reason) < 4 || len(reason) > 240 {
		return paymentFailure(apperror.Invalid, "invalid_personnel_decision", "Selecciona una decisión e indica el motivo.")
	}
	tx, err := idempotency.Begin[bool](ctx, a.work, s, "billing.personnel.decision:"+id, []string{decision, reason})
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return nil
	}
	ctx = tx.Context()
	request, err := a.repo.LockRequest(ctx, s, id)
	if err != nil {
		return err
	}
	if request.Status != "requested" {
		return paymentFailure(apperror.Conflict, "personnel_request_decided", "La solicitud ya tiene una decisión.")
	}
	if request.RequestedBy == s.UserID {
		return paymentFailure(apperror.Forbidden, "personnel_self_approval", "No puedes aprobar tu propia solicitud.")
	}
	if err = a.repo.Decide(ctx, s, id, decision, reason); err != nil {
		return err
	}
	return tx.CommitResult(ctx, true)
}
