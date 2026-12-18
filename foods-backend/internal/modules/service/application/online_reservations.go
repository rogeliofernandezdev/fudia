package application

import (
	"context"
	"crypto/sha256"
	"errors"
	"fmt"
	"regexp"
	"strings"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/service/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/service/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type OnlineReservationRepository interface {
	OnlineOptions(context.Context, scope) (contracts.ReservationOptions, error)
	LockOnlineTables(context.Context, scope) error
	AvailableOnlineTable(context.Context, scope, time.Time, int, int) (OnlineReservationTable, error)
}
type OnlineReservationTable struct{ ID, Name, Zone string }

const onlineReservationDurationMinutes = 90

type ReservationModuleAccess interface {
	ActiveModules(context.Context, string) (map[string]bool, error)
}
type OnlineReservations struct {
	reservations *Reservations
	repo         OnlineReservationRepository
	access       ReservationModuleAccess
}

func NewOnlineReservations(reservations *Reservations, repo OnlineReservationRepository, access ReservationModuleAccess) *OnlineReservations {
	return &OnlineReservations{reservations, repo, access}
}
func (a *OnlineReservations) authorize(ctx context.Context, s scope) error {
	modules, err := a.access.ActiveModules(ctx, s.OrganizationID)
	if err != nil {
		return serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos consultar las reservas del local.")
	}
	if !modules["reservas"] || !modules["whatsapp_bot"] {
		return serviceFailure(apperror.Forbidden, "online_reservations_disabled", "Este local no recibe reservas por el chat. Comunícate con el local.")
	}
	return nil
}
func (a *OnlineReservations) Options(ctx context.Context, s scope) (contracts.ReservationOptions, error) {
	var out contracts.ReservationOptions
	tx, err := a.reservations.work.Begin(ctx, unitofwork.Options{ReadOnly: true, RepeatableRead: true})
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	if err := a.authorize(tx.Context(), s); err != nil {
		return out, err
	}
	out, err = a.repo.OnlineOptions(tx.Context(), s)
	out.DurationMinutes = onlineReservationDurationMinutes
	if err != nil {
		return out, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos consultar las reservas del local.")
	}
	return out, tx.Commit(ctx)
}

var reservationPhone = regexp.MustCompile(`^\+?[1-9][0-9]{7,14}$`)

func reservationStart(options contracts.ReservationOptions, date, hour string, guests int) (time.Time, error) {
	if guests < 1 || guests > 100 {
		return time.Time{}, serviceFailure(apperror.Invalid, "invalid_reservation_guests", "Indica una cantidad válida de personas (entre 1 y 100).")
	}
	zone, err := time.LoadLocation(options.Timezone)
	if err != nil {
		return time.Time{}, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos validar el horario del local.")
	}
	start, err := time.ParseInLocation("2006-01-02 15:04", date+" "+hour, zone)
	if err != nil || start.Format("2006-01-02 15:04") != date+" "+hour || !start.After(time.Now()) {
		return time.Time{}, serviceFailure(apperror.Invalid, "invalid_reservation_date", "Elige una fecha y hora futuras.")
	}
	return start, nil
}
func onlineReservationDuration(requested int) (int, error) {
	if requested == 0 {
		return onlineReservationDurationMinutes, nil
	}
	if requested < 15 || requested > 360 {
		return 0, serviceFailure(apperror.Invalid, "invalid_reservation_duration", "Indica una duración válida entre 15 minutos y 6 horas.")
	}
	return requested, nil
}
func (a *OnlineReservations) Availability(ctx context.Context, s scope, in contracts.ReservationSlot) (contracts.ReservationAvailability, error) {
	duration, err := onlineReservationDuration(in.DurationMinutes)
	if err != nil {
		return contracts.ReservationAvailability{}, err
	}
	out := contracts.ReservationAvailability{DurationMinutes: duration}
	tx, err := a.reservations.work.Begin(ctx, unitofwork.Options{ReadOnly: true, RepeatableRead: true})
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	if err = a.authorize(tx.Context(), s); err != nil {
		return out, err
	}
	options, err := a.repo.OnlineOptions(tx.Context(), s)
	if err != nil {
		return out, err
	}
	start, err := reservationStart(options, in.Date, in.Time, in.Guests)
	if err != nil {
		return out, err
	}
	table, err := a.repo.AvailableOnlineTable(tx.Context(), s, start, duration, in.Guests)
	if err != nil {
		return out, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos comprobar la disponibilidad.")
	}
	out.Available = table.ID != ""
	end := start.Add(time.Duration(duration) * time.Minute)
	out.EndDate, out.EndTime = end.Format("2006-01-02"), end.Format("15:04")
	return out, tx.Commit(ctx)
}

func (a *OnlineReservations) Request(ctx context.Context, s scope, in contracts.ReservationRequest) (contracts.ReservationReceipt, error) {
	var out contracts.ReservationReceipt
	if !idempotency.ValidKey(in.ConversationID) || len(in.ConversationID) > 80 || !idempotency.ValidKey(in.RequestID) || len(in.RequestID) > 80 || !reservationPhone.MatchString(in.CustomerPhone) {
		return out, serviceFailure(apperror.Invalid, "invalid_reservation_request", "Completa los datos de contacto y confirma nuevamente la reserva.")
	}
	// The journal is independent of administrative actors and scoped to the QR's local.
	s.UserID = ""
	identity := fmt.Sprintf("%d:%s%s", len(in.ConversationID), in.ConversationID, in.RequestID)
	key := fmt.Sprintf("reservation:%x", sha256.Sum256([]byte(identity)))
	ctx = idempotency.WithKey(ctx, key)
	tx, err := idempotency.Begin[contracts.ReservationReceipt](ctx, a.reservations.work, s, "service.reservation.online", in)
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	if err := a.authorize(tx.Context(), s); err != nil {
		return out, err
	}
	if tx.Replay {
		return tx.Result, nil
	}
	options, err := a.repo.OnlineOptions(tx.Context(), s)
	if err != nil {
		return out, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos consultar las reservas del local.")
	}
	acceptedAutoConfirm := in.ExpectedAutoConfirm != nil && *in.ExpectedAutoConfirm
	if options.DepositAmount != in.ExpectedDepositAmount || options.ToleranceMinutes != in.ExpectedToleranceMinutes || acceptedAutoConfirm != options.AutoConfirm {
		return out, serviceFailure(apperror.Conflict, "reservation_policy_changed", "La política de reservas del local cambió. Revisa los datos y vuelve a confirmar.")
	}
	duration, err := onlineReservationDuration(in.DurationMinutes)
	if err != nil {
		return out, err
	}
	startsAt, err := reservationStart(options, in.Date, in.Time, in.Guests)
	if err != nil {
		return out, err
	}
	if err = a.repo.LockOnlineTables(tx.Context(), s); err != nil {
		return out, err
	}
	table, err := a.repo.AvailableOnlineTable(tx.Context(), s, startsAt, duration, in.Guests)
	if err != nil {
		return out, err
	}
	if table.ID == "" {
		return out, serviceFailure(apperror.Conflict, "reservation_unavailable", "Para esa hora las mesas están ocupadas. Elige otro horario.")
	}
	draft := domain.ReservationInput{CustomerName: strings.TrimSpace(in.CustomerName), CustomerPhone: in.CustomerPhone, StartsAt: startsAt.Format(time.RFC3339), Guests: in.Guests, DurationMinutes: duration, TableID: &table.ID, Notes: in.Notes, ToleranceMinutes: &options.ToleranceMinutes, DepositAmount: &options.DepositAmount}
	if _, ok := domain.ParseReservationInput(&draft); !ok {
		return out, serviceFailure(apperror.Invalid, "invalid_reservation", "Revisa nombre, fecha, hora, personas y notas de la reserva.")
	}
	if err := a.reservations.linkCustomer(tx.Context(), s, &draft); err != nil {
		return out, err
	}
	item, err := a.reservations.repo.Create(tx.Context(), s, draft, startsAt)
	if errors.Is(err, ErrConflict) {
		return out, errReservationTaken
	}
	if err != nil {
		return out, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos registrar tu solicitud de reserva.")
	}
	if options.AutoConfirm {
		if _, err = a.reservations.repo.SetStatus(tx.Context(), s, item.ID, "confirmed"); err != nil {
			return out, err
		}
		item.Status = "confirmed"
	}
	end := startsAt.Add(time.Duration(duration) * time.Minute)
	out = contracts.ReservationReceipt{Country: options.Country, OrganizationName: options.OrganizationName, LocationName: options.LocationName, LocationAddress: options.LocationAddress, LocationPhone: options.LocationPhone, CustomerName: item.CustomerName, CustomerPhone: item.CustomerPhone, Date: in.Date, Time: in.Time, EndDate: end.Format("2006-01-02"), EndTime: end.Format("15:04"), DurationMinutes: item.DurationMinutes, TableName: table.Name, TableZone: table.Zone, Notes: item.Notes, Timezone: options.Timezone, CurrencySymbol: options.CurrencySymbol, CurrencyDecimals: options.CurrencyDecimals, CurrencyPosition: options.CurrencyPosition, Guests: item.Guests, Status: item.Status, DepositAmount: item.DepositAmount, DepositStatus: item.DepositStatus, ToleranceMinutes: item.ToleranceMinutes}
	if err := tx.CommitResult(ctx, out); err != nil {
		return out, err
	}
	_ = a.reservations.audit.Record(ctx, s, "reservation.requested_online", "reservation", item.ID)
	return out, nil
}
