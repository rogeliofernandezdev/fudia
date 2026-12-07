package application

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/modules/service/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

func (a *Concierge) WithReservations(reservations contracts.OnlineReservations) *Concierge {
	a.reservations = reservations
	return a
}
func (a *Concierge) ReservationOptions(ctx context.Context, token string) (contracts.ReservationOptions, error) {
	qr, err := a.resolve(ctx, token)
	if err != nil {
		return contracts.ReservationOptions{}, err
	}
	if a.reservations == nil {
		return contracts.ReservationOptions{}, conciergeFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos consultar las reservas del local.")
	}
	return a.reservations.Options(ctx, qr.Scope)
}
func (a *Concierge) RequestReservation(ctx context.Context, token string, in contracts.ReservationRequest) (contracts.ReservationReceipt, error) {
	qr, err := a.resolve(ctx, token)
	if err != nil {
		return contracts.ReservationReceipt{}, err
	}
	if a.reservations == nil {
		return contracts.ReservationReceipt{}, conciergeFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos registrar tu solicitud de reserva.")
	}
	return a.reservations.Request(ctx, qr.Scope, in)
}

func (a *Concierge) ReservationAvailability(ctx context.Context, token string, in contracts.ReservationSlot) (contracts.ReservationAvailability, error) {
	qr, err := a.resolve(ctx, token)
	if err != nil {
		return contracts.ReservationAvailability{}, err
	}
	if a.reservations == nil {
		return contracts.ReservationAvailability{}, conciergeFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos comprobar la disponibilidad.")
	}
	return a.reservations.Availability(ctx, qr.Scope, in)
}
