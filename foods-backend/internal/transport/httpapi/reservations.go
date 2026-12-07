package httpapi

import (
	"net/http"
)

type ReservationsHandler interface {
	ReservationAvailability(http.ResponseWriter, *http.Request)
	ListReservations(http.ResponseWriter, *http.Request)
	CreateReservation(http.ResponseWriter, *http.Request)
	UpdateReservation(http.ResponseWriter, *http.Request)
	UpdateReservationStatus(http.ResponseWriter, *http.Request)
}

func (a *API) reservationAvailability(w http.ResponseWriter, r *http.Request) {
	a.handlers.Reservations.ReservationAvailability(w, r)
}

func (a *API) listReservations(w http.ResponseWriter, r *http.Request) {
	a.handlers.Reservations.ListReservations(w, r)
}
func (a *API) createReservation(w http.ResponseWriter, r *http.Request) {
	a.handlers.Reservations.CreateReservation(w, r)
}
func (a *API) updateReservation(w http.ResponseWriter, r *http.Request) {
	a.handlers.Reservations.UpdateReservation(w, r)
}
func (a *API) updateReservationStatus(w http.ResponseWriter, r *http.Request) {
	a.handlers.Reservations.UpdateReservationStatus(w, r)
}
func (a *API) chargeReservationDeposit(w http.ResponseWriter, r *http.Request) {
	a.handlers.Payments.ChargeDeposit(w, r)
}
func (a *API) refundReservationDeposit(w http.ResponseWriter, r *http.Request) {
	a.handlers.Payments.RefundDeposit(w, r)
}
