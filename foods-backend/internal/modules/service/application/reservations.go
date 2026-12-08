package application

import (
	"context"
	"errors"
	audit "github.com/foods-platform/foods-backend/internal/modules/audit/application"
	billingcontracts "github.com/foods-platform/foods-backend/internal/modules/billing/contracts"
	noticecontracts "github.com/foods-platform/foods-backend/internal/modules/notifications/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/service/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
	"strings"
	"time"
)

type ReservationPage struct {
	ObservedAt string                   `json:"observedAt"`
	Items      []domain.ReservationView `json:"items"`
	Total      int                      `json:"total"`
	Page       int                      `json:"page"`
	PageSize   int                      `json:"pageSize"`
	// DefaultToleranceMinutes: tolerancia del local que toma una reserva nueva.
	DefaultToleranceMinutes int `json:"defaultToleranceMinutes"`
	// DefaultDepositAmount: garantía del local para una reserva nueva («0.00» = sin costo).
	DefaultDepositAmount string `json:"defaultDepositAmount"`
}

// ReservationFilter permite leer hasta seis semanas completas sin paginación.
type ReservationFilter struct {
	Query, Status string
	Page, Size    int
	Calendar      bool
	From, To      string
}
type ReservationRepository interface {
	List(context.Context, scope, ReservationFilter) (ReservationPage, error)
	CustomerAvailable(context.Context, scope, string) (bool, error)
	TableSeats(context.Context, scope, string) (int, error)
	Overlaps(context.Context, scope, domain.ReservationInput, string) (bool, error)
	AvailableTables(context.Context, scope, time.Time, int, int, string) ([]ReservationTableAvailability, error)
	Create(context.Context, scope, domain.ReservationInput, time.Time) (domain.ReservationView, error)
	Update(context.Context, scope, string, domain.ReservationInput, time.Time) (domain.ReservationView, error)
	Status(context.Context, scope, string, bool) (string, error)
	EditState(context.Context, scope, string, bool) (ReservationEditState, error)
	SetStatus(context.Context, scope, string, string) (int64, error)
	// Seat pasa la reserva a «En mesa» con la mesa indicada o la que ya tenía;
	// devuelve false si quedaría sin mesa.
	Seat(context.Context, scope, string, string) (bool, error)
	// LockSeatingTable acquires the target table before the reservation row.
	LockSeatingTable(context.Context, scope, string, string) (string, error)
	// RegisterCustomer prerregistra en Clientes a quien reserva, por su teléfono:
	// reutiliza el cliente si el número ya existe en la empresa. Devuelve "" si
	// el teléfono no alcanza para identificarlo.
	RegisterCustomer(context.Context, scope, string, string) (string, error)
	// Defaults devuelve la tolerancia de llegada y la garantía configuradas en el local.
	Defaults(context.Context, scope) (ReservationDefaults, error)
	// ExpireOverdue pasa a «No asistió» las reservas pendientes o confirmadas
	// cuya hora más la tolerancia ya pasó, en todas las empresas y locales.
	ExpireOverdue(context.Context, int) ([]domain.ExpiredReservation, error)
}

type ReservationEditState struct {
	Status   string
	StartsAt time.Time
}

// errReservationTaken: la base rechazó el horario (reservations_table_no_overlap)
// porque otra reserva de la mesa se confirmó entre la validación y el guardado.
var errReservationTaken = serviceFailure(apperror.Conflict, "reservation_conflict", "La mesa está ocupada o ya tiene una reserva en ese horario.")

// ReservationDefaults son los valores del local que toma una reserva nueva.
type ReservationDefaults struct {
	ObservedAt       string
	ToleranceMinutes int
	DepositAmount    string
}

type Reservations struct {
	repo    ReservationRepository
	work    unitofwork.Manager
	audit   audit.Repository
	notices noticecontracts.Publisher
	// deposits devuelve o retiene en Caja la garantía cobrada al cancelar.
	deposits billingcontracts.ReservationDeposits
}

// WithDeposits conecta la garantía cobrada en Caja.
func (a *Reservations) WithDeposits(deposits billingcontracts.ReservationDeposits) *Reservations {
	a.deposits = deposits
	return a
}

// WithNotices avisa en la campana de caja las reservas vencidas por el barrido.
func (a *Reservations) WithNotices(notices noticecontracts.Publisher) *Reservations {
	a.notices = notices
	return a
}

func NewReservations(repo ReservationRepository, work unitofwork.Manager, audit audit.Repository) *Reservations {
	return &Reservations{repo: repo, work: work, audit: audit}
}
func (a *Reservations) List(ctx context.Context, s scope, f ReservationFilter) (ReservationPage, error) {
	f.Query = strings.TrimSpace(f.Query)
	f.Status = strings.TrimSpace(f.Status)
	if f.Status != "" && !domain.ValidReservationStatus(f.Status) && f.Status != domain.ReservationAttended {
		return ReservationPage{}, serviceFailure(apperror.Invalid, "invalid_reservation_status", "El estado de reserva no es válido.")
	}
	if (f.Calendar || f.From != "" || f.To != "") && (!f.Calendar || !domain.ValidReservationCalendarRange(f.From, f.To)) {
		return ReservationPage{}, serviceFailure(apperror.Invalid, "invalid_reservation_range", "Selecciona un período válido de hasta 42 días.")
	}
	tx, err := a.work.Begin(ctx, unitofwork.Options{ReadOnly: true, RepeatableRead: true})
	if err != nil {
		return ReservationPage{}, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos cargar las reservas.")
	}
	defer tx.Rollback(ctx)
	out, err := a.repo.List(tx.Context(), s, f)
	if err != nil {
		return out, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos cargar las reservas.")
	}
	defaults, err := a.repo.Defaults(tx.Context(), s)
	if err != nil {
		return out, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos cargar las reservas.")
	}
	out.DefaultToleranceMinutes, out.DefaultDepositAmount = defaults.ToleranceMinutes, defaults.DepositAmount
	out.ObservedAt = defaults.ObservedAt
	if err := tx.Commit(ctx); err != nil {
		return out, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos cargar las reservas.")
	}
	return out, nil
}
func (a *Reservations) validateReferences(ctx context.Context, s scope, in domain.ReservationInput, exclude string) error {
	if in.CustomerID != nil {
		ok, err := a.repo.CustomerAvailable(ctx, s, *in.CustomerID)
		if err != nil || !ok {
			return serviceFailure(apperror.Invalid, "invalid_customer", "El cliente seleccionado no está disponible.")
		}
	}
	if in.TableID != nil {
		seats, err := a.repo.TableSeats(ctx, s, *in.TableID)
		if errors.Is(err, ErrNotFound) {
			return serviceFailure(apperror.Invalid, "invalid_table", "La mesa seleccionada no está disponible en este local.")
		}
		if err != nil {
			return serviceFailure(apperror.Invalid, "reservation_unavailable", "No pudimos validar la mesa.")
		}
		if in.Guests > seats {
			return serviceFailure(apperror.Invalid, "table_capacity", "La mesa seleccionada no tiene capacidad suficiente.")
		}
		conflict, err := a.repo.Overlaps(ctx, s, in, exclude)
		if err != nil {
			return serviceFailure(apperror.Invalid, "reservation_unavailable", "No pudimos validar la disponibilidad de la mesa.")
		}
		if conflict {
			// 409 en ambos caminos: la validación de la aplicación y la
			// restricción reservations_table_no_overlap describen el mismo
			// conflicto con el estado actual de la mesa.
			return errReservationTaken
		}
	}
	return nil
}

// linkCustomer prerregistra en Clientes a quien reserva cuando la reserva no
// trae un cliente elegido: lo reconoce por su teléfono o lo crea con su nombre.
// Sin teléfono no hay cómo distinguirlo y la reserva queda sin cliente.
func (a *Reservations) linkCustomer(ctx context.Context, s scope, in *domain.ReservationInput) error {
	if in.CustomerID != nil {
		return nil
	}
	id, err := a.repo.RegisterCustomer(ctx, s, in.CustomerPhone, in.CustomerName)
	if err != nil {
		return serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos registrar al cliente de la reserva.")
	}
	if id != "" {
		in.CustomerID = &id
	}
	return nil
}
func (a *Reservations) Create(ctx context.Context, s scope, in domain.ReservationInput) (domain.ReservationView, error) {
	var result domain.ReservationView
	startsAt, ok := domain.ParseReservationInput(&in)
	if !ok {
		return result, serviceFailure(apperror.Invalid, "invalid_reservation", "Completa cliente, fecha, hora y personas; la tolerancia va de 0 a 240 minutos y la garantía admite hasta dos decimales.")
	}
	in.StartsAt = startsAt.UTC().Format(time.RFC3339)

	tx, err := idempotency.Begin[domain.ReservationView](ctx, a.work, s, "service.reservation.create", in)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	if in.ToleranceMinutes == nil || in.DepositAmount == nil {
		defaults, err := a.repo.Defaults(tx.Context(), s)
		if err != nil {
			return result, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos registrar la reserva.")
		}
		if in.ToleranceMinutes == nil {
			in.ToleranceMinutes = &defaults.ToleranceMinutes
		}
		if in.DepositAmount == nil {
			in.DepositAmount = &defaults.DepositAmount
		}
	}
	if err := a.validateReferences(tx.Context(), s, in, ""); err != nil {
		return result, err
	}
	if err := a.linkCustomer(tx.Context(), s, &in); err != nil {
		return result, err
	}
	item, err := a.repo.Create(tx.Context(), s, in, startsAt)
	if errors.Is(err, ErrConflict) {
		return result, errReservationTaken
	}
	if err != nil {
		return result, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos registrar la reserva.")
	}
	if err := tx.CommitResult(ctx, item); err != nil {
		return result, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos registrar la reserva.")
	}
	_ = a.audit.Record(ctx, s, "reservation.created", "reservation", item.ID)
	return item, nil

}
func (a *Reservations) Update(ctx context.Context, s scope, id string, in domain.ReservationInput) (domain.ReservationView, error) {
	var result domain.ReservationView
	startsAt, ok := domain.ParseReservationInput(&in)
	if !ok {
		return result, serviceFailure(apperror.Invalid, "invalid_reservation", "Completa cliente, fecha, hora y personas; la tolerancia va de 0 a 240 minutos y la garantía admite hasta dos decimales.")
	}
	in.StartsAt = startsAt.UTC().Format(time.RFC3339)
	// The claim comes first: a replay answers the original edit even if the
	// reservation was seated or cancelled afterwards.
	tx, err := idempotency.Begin[domain.ReservationView](ctx, a.work, s, "service.reservation.update:"+id, in)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	current, err := a.repo.EditState(tx.Context(), s, id, false)
	if errors.Is(err, ErrNotFound) {
		return result, serviceFailure(apperror.NotFound, "reservation_not_found", "La reserva no existe.")
	} else if err != nil {
		return result, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos validar la reserva.")
	}
	if !domain.CanEditReservation(current.Status, current.StartsAt, time.Now()) {
		return result, serviceFailure(apperror.Conflict, "reservation_not_editable", "Solo puedes editar una reserva pendiente o confirmada antes de su hora de inicio.")
	}
	if err := a.validateReferences(tx.Context(), s, in, id); err != nil {
		return result, err
	}
	current, err = a.repo.EditState(tx.Context(), s, id, true)
	if err != nil {
		return result, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos validar la reserva.")
	}
	if !domain.CanEditReservation(current.Status, current.StartsAt, time.Now()) {
		return result, serviceFailure(apperror.Conflict, "reservation_not_editable", "Solo puedes editar una reserva pendiente o confirmada antes de su hora de inicio.")
	}
	if err := a.linkCustomer(tx.Context(), s, &in); err != nil {
		return result, err
	}
	item, err := a.repo.Update(tx.Context(), s, id, in, startsAt)
	if errors.Is(err, ErrConflict) {
		return result, errReservationTaken
	}
	if errors.Is(err, ErrNotFound) {
		return result, serviceFailure(apperror.Conflict, "reservation_not_editable", "La reserva ya inició y sus datos son de solo lectura.")
	}
	if err != nil {
		return result, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos actualizar la reserva.")
	}
	if err := tx.CommitResult(ctx, item); err != nil {
		return result, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos actualizar la reserva.")
	}
	_ = a.audit.Record(ctx, s, "reservation.updated", "reservation", item.ID)
	return item, nil

}

// SetStatus cambia el estado. Cancelar una reserva con la garantía cobrada
// exige decidir qué pasa con ella: deposit "refund" la devuelve desde el turno
// de caja del usuario y "retain" la deja en el local con su boleta.
func (a *Reservations) SetStatus(ctx context.Context, s scope, id, status, deposit, tableID string) error {
	if !domain.ValidReservationStatus(status) {
		return serviceFailure(apperror.Invalid, "invalid_reservation_status", "El estado de reserva no es válido.")
	}
	tx, err := a.work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		return serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos iniciar la actualización.")
	}
	defer tx.Rollback(ctx)
	if status == "seated" {
		lockedTable, err := a.repo.LockSeatingTable(tx.Context(), s, id, strings.TrimSpace(tableID))
		if errors.Is(err, ErrNotFound) {
			return serviceFailure(apperror.Invalid, "invalid_table", "La mesa no existe o está inactiva en este local.")
		} else if err != nil {
			return serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos validar la mesa.")
		}
		tableID = lockedTable
	}
	var current string
	err = func() error { v, e := a.repo.Status(tx.Context(), s, id, true); current = v; return e }()
	if errors.Is(err, ErrNotFound) {
		return serviceFailure(apperror.NotFound, "reservation_not_found", "La reserva no existe.")
	}
	if err != nil {
		return serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos validar la reserva.")
	}
	if !domain.ValidReservationTransition(current, status) {
		return serviceFailure(apperror.Conflict, "invalid_reservation_transition", "La reserva ya no admite ese cambio de estado.")
	}
	retainedOrder := ""
	if status == "cancelled" && current != status && a.deposits != nil {
		held, err := a.deposits.HeldDeposit(tx.Context(), s, id)
		if err != nil {
			return err
		}
		switch {
		case !held:
		case deposit == domain.DepositRefund:
			if err := a.deposits.RefundHeldDeposit(tx.Context(), s, id); err != nil {
				return err
			}
		case deposit == domain.DepositRetain:
			if retainedOrder, err = a.deposits.RetainHeldDeposit(tx.Context(), s, id); err != nil {
				return err
			}
		default:
			return serviceFailure(apperror.Conflict, "deposit_decision_required", "Elige si devuelves la garantía o el local la retiene.")
		}
	}
	if status == "seated" && current != status {
		// «En mesa» exige saber qué mesa ocupa el cliente: la elegida al
		// ubicarlo o la que la reserva ya tenía asignada.
		tableID = strings.TrimSpace(tableID)
		if tableID == "" {
			return serviceFailure(apperror.Invalid, "seat_table_required", "Elige la mesa donde se ubicó el cliente.")
		}
		seated, err := a.repo.Seat(tx.Context(), s, id, tableID)
		if errors.Is(err, ErrConflict) {
			return serviceFailure(apperror.Conflict, "table_unavailable", "La mesa está ocupada, reservada para otro cliente o no tiene capacidad suficiente.")
		}
		if err != nil {
			return serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos actualizar la reserva.")
		}
		if !seated {
			return serviceFailure(apperror.Invalid, "seat_table_required", "Elige la mesa donde se ubicó el cliente.")
		}
	} else if _, err = a.repo.SetStatus(tx.Context(), s, id, status); err != nil {
		return serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos actualizar la reserva.")
	}
	if err = tx.Commit(ctx); err != nil {
		return serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos confirmar la actualización.")
	}
	_ = a.audit.Record(ctx, s, "reservation.status_updated", "reservation", id)
	if retainedOrder != "" {
		a.deposits.IssueRetainedReceipt(ctx, s, retainedOrder)
	}
	return nil

}

// ExpireBatch acota cuántas reservas vence cada barrido; el resto espera al siguiente.
const ExpireBatch = 200

// ExpireOverdue cancela como «No asistió» las reservas cuya tolerancia venció y
// avisa a caja en la campana. Vencimiento y avisos se confirman juntos: si un
// aviso no se puede guardar, el lote se revierte y el siguiente barrido lo
// reintenta, sin reservas vencidas sin aviso ni avisos de reservas que siguen
// abiertas. La auditoría se registra después del commit.
func (a *Reservations) ExpireOverdue(ctx context.Context) (int, error) {
	tx, err := a.work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		return 0, err
	}
	defer tx.Rollback(ctx)
	expired, err := a.repo.ExpireOverdue(tx.Context(), ExpireBatch)
	if err != nil {
		return 0, err
	}
	if a.notices != nil {
		for _, item := range expired {
			s := scope{OrganizationID: item.OrganizationID, LocationID: item.LocationID}
			if err = a.notices.Publish(tx.Context(), s, noticecontracts.ReservationNoShow(item.ID, item.CustomerName, item.Guests, item.LocalTime, item.TableName, item.Deposit)); err != nil {
				return 0, err
			}
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return 0, err
	}
	for _, item := range expired {
		s := scope{OrganizationID: item.OrganizationID, LocationID: item.LocationID}
		_ = a.audit.Record(ctx, s, "reservation.no_show_expired", "reservation", item.ID)
	}
	return len(expired), nil
}
