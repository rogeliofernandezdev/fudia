package application

import (
	"context"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

type ReservationTableAvailability struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	Seats     int    `json:"seats"`
	Available bool   `json:"available"`
}

type ReservationAvailability struct {
	Items []ReservationTableAvailability `json:"items"`
}

func (a *Reservations) Availability(ctx context.Context, s scope, startsAt string, duration, guests int, excludeID string) (ReservationAvailability, error) {
	start, err := time.Parse(time.RFC3339, startsAt)
	if err != nil || duration < 15 || duration > 360 || guests < 1 || guests > 100 {
		return ReservationAvailability{}, serviceFailure(apperror.Invalid, "invalid_reservation_schedule", "Selecciona fecha, hora, duración de 15 a 360 minutos y de 1 a 100 personas.")
	}
	if !start.After(time.Now()) {
		return ReservationAvailability{}, serviceFailure(apperror.Invalid, "invalid_reservation_schedule", "Elige una fecha y hora futuras para la reserva.")
	}
	items, err := a.repo.AvailableTables(ctx, s, start, duration, guests, excludeID)
	if err != nil {
		return ReservationAvailability{}, serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos comprobar la disponibilidad de las mesas.")
	}
	return ReservationAvailability{Items: items}, nil
}
