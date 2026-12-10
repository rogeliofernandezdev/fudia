package application

import (
	"context"
	audit "github.com/foods-platform/foods-backend/internal/modules/audit/application"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

// TableReservationRepository owns the reservation/account association.
type TableReservationRepository interface {
	ClaimTable(context.Context, scope, string, string) (string, error)
	CompleteTable(context.Context, scope, string) (string, error)
	TransferTable(context.Context, scope, string, string, string) (string, string, error)
}

type TableReservations struct {
	repo  TableReservationRepository
	audit audit.Repository
}

func NewTableReservations(repo TableReservationRepository, audit audit.Repository) *TableReservations {
	return &TableReservations{repo: repo, audit: audit}
}

func (a *TableReservations) ClaimTable(ctx context.Context, s scope, tableID, orderID string) error {
	customer, err := a.repo.ClaimTable(ctx, s, tableID, orderID)
	if err != nil {
		return serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos validar la reserva de la mesa.")
	}
	if customer != "" {
		return serviceFailure(apperror.Conflict, "table_reserved", "La mesa está reservada para "+customer+". Ubica al cliente desde Reservas antes de abrir su comanda.")
	}
	return nil
}

func (a *TableReservations) CompleteTable(ctx context.Context, s scope, orderID string) error {
	id, err := a.repo.CompleteTable(ctx, s, orderID)
	if err != nil {
		return serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos completar la asistencia de la reserva.")
	}
	if id != "" {
		return a.audit.Record(ctx, s, "reservation.attended", "reservation", id)
	}
	return nil
}

func (a *TableReservations) TransferTable(ctx context.Context, s scope, fromTableID, toTableID, orderID string) error {
	movedID, conflictCustomer, err := a.repo.TransferTable(ctx, s, fromTableID, toTableID, orderID)
	if err != nil {
		return serviceFailure(apperror.Unavailable, "reservations_unavailable", "No pudimos validar las reservas de las mesas.")
	}
	if conflictCustomer != "" {
		return serviceFailure(apperror.Conflict, "table_reserved", "La mesa destino está reservada para "+conflictCustomer+".")
	}
	if movedID != "" {
		return a.audit.Record(ctx, s, "reservation.table_transferred", "reservation", movedID)
	}
	return nil
}
