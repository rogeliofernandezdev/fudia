package http

import (
	"encoding/json"
	"github.com/foods-platform/foods-backend/internal/modules/service/contracts"
	shared "github.com/foods-platform/foods-backend/internal/platform/httpapi"
	"net/http"
)

func (h *Handler) ReservationOptions(w http.ResponseWriter, r *http.Request) {
	out, err := h.service.ReservationOptions(r.Context(), r.PathValue("token"))
	respond(w, 200, out, err)
}
func (h *Handler) ReservationAvailability(w http.ResponseWriter, r *http.Request) {
	var in contracts.ReservationSlot
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if decoder.Decode(&in) != nil {
		shared.Fail(w, 400, "invalid_reservation", "Revisa la fecha, hora y personas.")
		return
	}
	out, err := h.service.ReservationAvailability(r.Context(), r.PathValue("token"), in)
	respond(w, 200, out, err)
}
func (h *Handler) RequestReservation(w http.ResponseWriter, r *http.Request) {
	var in contracts.ReservationRequest
	decoder := json.NewDecoder(r.Body)
	decoder.DisallowUnknownFields()
	if decoder.Decode(&in) != nil {
		shared.Fail(w, 400, "invalid_reservation_request", "Revisa los datos de tu reserva.")
		return
	}
	out, err := h.service.RequestReservation(r.Context(), r.PathValue("token"), in)
	respond(w, 200, out, err)
}
