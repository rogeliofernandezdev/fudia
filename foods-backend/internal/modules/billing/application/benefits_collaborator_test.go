package application

import (
	"context"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
)

func TestTemporaryCollaboratorCanUseCheckoutBenefitsWithoutAdminRights(t *testing.T) {
	ctx := context.Background()

	// 1. Colaborador temporal activo en turno (sin cash.manage ni permisos permanentes de beneficios):
	//    puede aplicar descuentos y solicitar cortesías al cobrar sus mesas.
	tempRepo := &collectionRepo{shift: &domain.CollectionShift{ID: "shift-1"}}
	tempPerms := collectionPermissions{allowed: map[string]bool{"orders.read": true}}
	payments := NewPayments(tempRepo, nil, nil, nil, nil).WithAuthorization(tempPerms)
	benefits := NewBenefits(nil, payments, nil, nil, tempPerms)

	if err := benefits.permitCheckoutBenefit(ctx, scope{}, "benefits.discount"); err != nil {
		t.Fatalf("active temporary collaborator must be allowed to apply discounts: %v", err)
	}
	if err := benefits.permitCheckoutBenefit(ctx, scope{}, "benefits.courtesy"); err != nil {
		t.Fatalf("active temporary collaborator must be allowed to request courtesies: %v", err)
	}
	// Permisos administrativos siguen bloqueados.
	for _, adminPerm := range []string{"benefits.manage", "benefits.associate", "benefits.void", "benefits.report", "benefits.authorize"} {
		if err := benefits.permit(ctx, scope{}, adminPerm); !forbiddenPermission(err) {
			t.Fatalf("temporary collaborator must not get %s: %v", adminPerm, err)
		}
	}

	// 2. Al retirarlo del turno (sin asignación vigente), pierde el acceso temporal de inmediato.
	tempRepo.shift = nil
	if err := benefits.permitCheckoutBenefit(ctx, scope{}, "benefits.discount"); !forbiddenPermission(err) {
		t.Fatalf("removed collaborator must be rejected: %v", err)
	}

	// 3. Un cajero con cash.manage cuyo rol fue restringido explícitamente sin benefits.discount
	//    NO hereda acceso temporal: la restricción del rol se respeta.
	restrictedRepo := &collectionRepo{shift: &domain.CollectionShift{ID: "shift-2"}}
	restrictedPerms := collectionPermissions{allowed: map[string]bool{"cash.manage": true}}
	restrictedPayments := NewPayments(restrictedRepo, nil, nil, nil, nil).WithAuthorization(restrictedPerms)
	restrictedBenefits := NewBenefits(nil, restrictedPayments, nil, nil, restrictedPerms)

	if err := restrictedBenefits.permitCheckoutBenefit(ctx, scope{}, "benefits.discount"); !forbiddenPermission(err) {
		t.Fatalf("cashier with cash.manage and explicitly revoked benefits.discount must stay forbidden: %v", err)
	}
}
