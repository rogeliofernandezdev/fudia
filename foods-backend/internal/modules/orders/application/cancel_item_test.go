package application

import (
	"context"
	"errors"
	"strings"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/orders/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

type cancelItemRepo struct {
	OrderRepository
	state           CancelItemState
	usageCalls      int
	beforeUsage     map[string]float64
	afterUsage      map[string]float64
	recipeAfter     map[string]float64
	deletedItemID   string
	deletedReason   string
	refreshedOrder  domain.Order
	completedCalled bool
}

func (r *cancelItemRepo) LockCancelItemState(context.Context, scope, string, string) (CancelItemState, error) {
	return r.state, nil
}
func (r *cancelItemRepo) QuantityUsage(context.Context, scope, string) (map[string]float64, error) {
	r.usageCalls++
	if r.usageCalls == 1 {
		return r.beforeUsage, nil
	}
	return r.afterUsage, nil
}
func (r *cancelItemRepo) RecipeProductUsage(context.Context, scope, string) (map[string]float64, error) {
	return r.recipeAfter, nil
}
func (r *cancelItemRepo) DeleteOrderItemAndSync(_ context.Context, _ scope, _, itemID, _ string, _ float64, reason string) error {
	r.deletedItemID = itemID
	r.deletedReason = reason
	return nil
}
func (r *cancelItemRepo) CompleteDeliveredAccount(context.Context, scope, string) (bool, error) {
	r.completedCalled = true
	return false, nil
}
func (r *cancelItemRepo) Detail(context.Context, scope, string) (domain.Order, float64, error) {
	return r.refreshedOrder, r.state.NetPaid, nil
}

type cancelItemStock struct {
	netRecipe       map[string]float64
	desiredRecipe   map[string]float64
	qtyDelta        map[string]float64
	qtyMovementType string
	recipeDelta     map[string]float64
	costsCaptured   bool
}

func (s *cancelItemStock) ApplyOrderQuantityDelta(_ context.Context, _ scope, _ string, delta map[string]float64, movementType string) error {
	s.qtyDelta = delta
	s.qtyMovementType = movementType
	return nil
}
func (s *cancelItemStock) NetRecipeUsage(context.Context, scope, string) (map[string]float64, error) {
	return s.netRecipe, nil
}
func (s *cancelItemStock) DesiredRecipeUsage(context.Context, scope, map[string]float64) (map[string]float64, error) {
	return s.desiredRecipe, nil
}
func (s *cancelItemStock) ApplyRecipeUsageDelta(_ context.Context, _ scope, _ string, delta map[string]float64) error {
	s.recipeDelta = delta
	return nil
}
func (s *cancelItemStock) LockOrderCostProducts(context.Context, scope, map[string]float64) error {
	return nil
}
func (s *cancelItemStock) CaptureOrderCosts(context.Context, scope, string) error {
	s.costsCaptured = true
	return nil
}

type cancelItemWork struct{}
type cancelItemTx struct{ ctx context.Context }

func (cancelItemWork) Begin(ctx context.Context, _ unitofwork.Options) (unitofwork.Transaction, error) {
	return cancelItemTx{ctx: ctx}, nil
}
func (t cancelItemTx) Context() context.Context { return t.ctx }
func (cancelItemTx) Commit(context.Context) error { return nil }
func (cancelItemTx) Rollback(context.Context) error { return nil }

type cancelItemAudit struct{}

func (cancelItemAudit) Record(context.Context, scope, string, string, string) error { return nil }

func TestCancelItemReversesStockAndValidatesGuards(t *testing.T) {
	ctx := context.Background()
	owner := scope{OrganizationID: "org-1", LocationID: "loc-1", UserID: "waiter-1"}
	baseOrder := domain.Order{
		ID:          "order-1",
		Channel:     "salon",
		Status:      "preparando",
		WaiterID:    "waiter-1",
		Subtotal:    "50.00",
		DeliveryFee: "0.00",
		Total:       "50.00",
	}

	t.Run("cancela plato no iniciado y devuelve stock y receta", func(t *testing.T) {
		repo := &cancelItemRepo{
			state: CancelItemState{
				Order:         baseOrder,
				ItemFound:     true,
				ItemName:      "Arroz con mariscos",
				ItemQty:       1,
				ItemUnitPrice: 20,
				ItemCount:     2,
			},
			beforeUsage: map[string]float64{"prod-a": 1, "prod-b": 1},
			afterUsage:  map[string]float64{"prod-a": 1},
			recipeAfter: map[string]float64{"prod-a": 1},
			refreshedOrder: domain.Order{
				ID:       "order-1",
				Channel:  "salon",
				Status:   "entregado",
				Subtotal: "30.00",
				Total:    "30.00",
			},
		}
		stock := &cancelItemStock{
			netRecipe:     map[string]float64{"ing-rice": 0.3, "ing-shrimp": 0.2},
			desiredRecipe: map[string]float64{"ing-rice": 0.1},
		}
		svc := New(repo, cancelItemWork{}, cancelItemAudit{}, stock)

		out, err := svc.CancelItem(ctx, owner, "order-1", "item-2", CancelItemInput{Reason: "  Cliente cambió de opinión  "})
		if err != nil {
			t.Fatalf("unexpected error: %v", err)
		}
		if out.Total != "30.00" || repo.deletedItemID != "item-2" || repo.deletedReason != "Cliente cambió de opinión" {
			t.Fatalf("unexpected cancel outcome: out=%+v deleted=%q reason=%q", out, repo.deletedItemID, repo.deletedReason)
		}
		if stock.qtyMovementType != "sale_reversal" || stock.qtyDelta["prod-b"] != -1 {
			t.Fatalf("expected sale_reversal -1 on prod-b, got type=%q delta=%v", stock.qtyMovementType, stock.qtyDelta)
		}
		if stock.recipeDelta["ing-shrimp"] != -0.2 || !stock.costsCaptured {
			t.Fatalf("expected recipe reversal and cost capture, got delta=%v captured=%v", stock.recipeDelta, stock.costsCaptured)
		}
	})

	cases := []struct {
		name  string
		scope scope
		state CancelItemState
		in    CancelItemInput
		code  string
	}{
		{
			name:  "otro mozo no puede cancelar",
			scope: scope{OrganizationID: "org-1", LocationID: "loc-1", UserID: "waiter-2"},
			state: CancelItemState{Order: baseOrder, ItemFound: true, ItemCount: 2},
			code:  "order_assigned_to_another_waiter",
		},
		{
			name:  "plato ya en preparación o entregado",
			scope: owner,
			state: CancelItemState{Order: baseOrder, ItemFound: true, ItemCount: 2, ItemStarted: true},
			code:  "item_already_started",
		},
		{
			name:  "último plato del pedido",
			scope: owner,
			state: CancelItemState{Order: baseOrder, ItemFound: true, ItemCount: 1},
			code:  "last_order_item",
		},
		{
			name:  "cuenta cerrada",
			scope: owner,
			state: CancelItemState{Order: domain.Order{ID: "order-1", Channel: "salon", Status: "confirmado", WaiterID: "waiter-1", BillClosedAt: "2026-12-18T12:00:00Z"}, ItemFound: true, ItemCount: 2},
			code:  "order_bill_closed",
		},
		{
			name:  "plato ya cobrado",
			scope: owner,
			state: CancelItemState{Order: baseOrder, ItemFound: true, ItemCount: 2, ItemHasPayments: true},
			code:  "item_has_payments",
		},
		{
			name:  "pedido con beneficios activos",
			scope: owner,
			state: CancelItemState{Order: baseOrder, ItemFound: true, ItemCount: 2, OrderHasBenefits: true},
			code:  "order_has_benefits",
		},
		{
			name:  "pago neto excede nuevo total",
			scope: owner,
			state: CancelItemState{Order: baseOrder, ItemFound: true, ItemQty: 1, ItemUnitPrice: 20, ItemCount: 2, NetPaid: 35},
			code:  "refund_required_before_cancel",
		},
		{
			name:  "motivo demasiado largo",
			scope: owner,
			state: CancelItemState{Order: baseOrder, ItemFound: true, ItemCount: 2},
			in:    CancelItemInput{Reason: strings.Repeat("a", 241)},
			code:  "invalid_reason",
		},
	}

	for _, tc := range cases {
		t.Run(tc.name, func(t *testing.T) {
			repo := &cancelItemRepo{state: tc.state}
			svc := New(repo, cancelItemWork{}, cancelItemAudit{}, &cancelItemStock{})
			_, err := svc.CancelItem(ctx, tc.scope, "order-1", "item-2", tc.in)
			var appErr *apperror.Error
			if err == nil || !errors.As(err, &appErr) || appErr.Code != tc.code {
				t.Fatalf("expected code %q, got err=%v", tc.code, err)
			}
			if repo.deletedItemID != "" {
				t.Fatalf("must not delete item when guard rejects")
			}
		})
	}
}
