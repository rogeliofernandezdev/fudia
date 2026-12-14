package application

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/modules/purchasing/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/purchasing/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

// The benefits use case authorizes and owns this transaction. The supplier
// directory remains owned by Purchasing, even when Compras is not enabled.
func (a *Purchasing) RegisterBeneficiaryInTx(ctx context.Context, s scope, in contracts.ExternalBeneficiaryInput) (string, error) {
	normalized, message := domain.NormalizeSupplier(domain.SupplierInput{Name: in.Name, TaxID: in.TaxID, Email: in.Email, Phone: in.Phone})
	if message != "" {
		return "", purchaseFailure(apperror.Invalid, "invalid_supplier", message)
	}
	saved, err := a.repo.CreateSupplier(ctx, s, normalized)
	if err != nil {
		return "", purchaseFailure(apperror.Conflict, "supplier_conflict", "Revisa el proveedor y su identificación.")
	}
	if err = a.audit.Record(ctx, s, "supplier.created", "supplier", saved.ID); err != nil {
		return "", err
	}
	return saved.ID, nil
}
func (a *Purchasing) UpdateBeneficiaryInTx(ctx context.Context, s scope, id string, in contracts.ExternalBeneficiaryInput) (string, error) {
	normalized, message := domain.NormalizeSupplier(domain.SupplierInput{Name: in.Name, TaxID: in.TaxID, Email: in.Email, Phone: in.Phone})
	if message != "" {
		return "", purchaseFailure(apperror.Invalid, "invalid_supplier", message)
	}
	saved, err := a.repo.UpdateSupplier(ctx, s, id, normalized)
	if err != nil {
		return "", purchaseFailure(apperror.Conflict, "supplier_conflict", "Revisa el proveedor y su identificación.")
	}
	if in.Active != nil {
		if !*in.Active {
			open, openErr := a.repo.SupplierHasOpenOrders(ctx, s, id)
			if openErr != nil {
				return "", purchaseFailure(apperror.Unavailable, "supplier_unavailable", "No pudimos validar el proveedor.")
			}
			if open {
				return "", purchaseFailure(apperror.Conflict, "supplier_in_use", "El proveedor tiene órdenes abiertas y no puede desactivarse.")
			}
		}
		if _, err = a.repo.SetSupplierActive(ctx, s, id, struct{ Active bool }{*in.Active}); err != nil {
			return "", purchaseFailure(apperror.Conflict, "supplier_conflict", "No pudimos actualizar el estado de la empresa externa.")
		}
	}
	if err = a.audit.Record(ctx, s, "supplier.updated", "supplier", saved.ID); err != nil {
		return "", err
	}
	return saved.ID, nil
}
