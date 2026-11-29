package application

import (
	"context"
	"errors"
	"math"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/inventory/contracts"
)

type purchaseLedgerFake struct {
	balance                      contracts.Balance
	current, average             float64
	updatedQuantity, updatedCost float64
	movement                     contracts.Movement
	writes                       int
	seenContext                  context.Context
	movementErr                  error
	recorded                     map[string]bool
}

func (f *purchaseLedgerFake) EnsureEntryBalance(ctx context.Context, _ scope, _ string) (int64, error) {
	f.seenContext = ctx
	return 1, nil
}
func (f *purchaseLedgerFake) LockEntryBalance(ctx context.Context, _ scope, _ string) (float64, float64, error) {
	f.seenContext = ctx
	return f.current, f.average, nil
}
func (f *purchaseLedgerFake) LockBalance(ctx context.Context, _ scope, _ string) (contracts.Balance, error) {
	f.seenContext = ctx
	return f.balance, nil
}
func (f *purchaseLedgerFake) SaveBalance(ctx context.Context, _ scope, _ string, quantity, cost float64) (int64, error) {
	f.seenContext = ctx
	f.updatedQuantity, f.updatedCost = quantity, cost
	f.writes++
	return 1, nil
}
func (f *purchaseLedgerFake) SaveMovement(ctx context.Context, _ scope, m contracts.Movement) error {
	f.seenContext = ctx
	f.movement = m
	f.writes++
	if f.movementErr == nil && m.SourceLine != "" {
		if f.recorded == nil {
			f.recorded = map[string]bool{}
		}
		f.recorded[movementIdentity(m)] = true
	}
	return f.movementErr
}
func (f *purchaseLedgerFake) MovementRecorded(ctx context.Context, _ scope, m contracts.Movement) (bool, error) {
	f.seenContext = ctx
	return f.recorded[movementIdentity(m)], nil
}
func movementIdentity(m contracts.Movement) string {
	return m.SourceType + "|" + m.SourceID + "|" + m.SourceLine + "|" + m.ItemID + "|" + m.Type
}
func near(a, b float64) bool { return math.Abs(a-b) < 0.00001 }

func TestPurchaseLedgerPreservesSubGramBalances(t *testing.T) {
	f := &purchaseLedgerFake{current: 0.9995, average: 100}
	if err := NewPurchaseLedger(f).ReceivePurchase(context.Background(), scope{}, contracts.PurchaseReceipt{ItemID: "item", ReceiptID: "receipt", Quantity: 1, UnitsPerPresentation: 1, UnitCost: 100}); err != nil {
		t.Fatal(err)
	}
	if f.updatedQuantity != 1.9995 || f.movement.Balance != 1.9995 {
		t.Fatalf("receipt rounded a recipe remainder: %#v", f)
	}
	f.balance = contracts.Balance{Quantity: 1.9995, AverageUnitCost: 100}
	if err := NewPurchaseLedger(f).ReturnPurchase(context.Background(), scope{}, contracts.PurchaseReturn{ItemID: "item", ReturnID: "return", Kind: "supplier_return", Quantity: 1, UnitsPerPresentation: 1, UnitCost: 100}); err != nil {
		t.Fatal(err)
	}
	if f.updatedQuantity != 0.9995 || f.movement.Balance != 0.9995 {
		t.Fatalf("return rounded a recipe remainder: %#v", f)
	}
}

func TestPurchaseLedgerOwnsWeightedAverageAndKardex(t *testing.T) {
	ctx := context.WithValue(context.Background(), "transaction", "active")
	f := &purchaseLedgerFake{current: 10, average: 2}
	ledger := NewPurchaseLedger(f)
	err := ledger.ReceivePurchase(ctx, scope{}, contracts.PurchaseReceipt{
		ItemID: "item", Quantity: 5, UnitsPerPresentation: 10,
		UnitCost: 30, ReceiptID: "receipt", Note: "recepcion",
	})
	if err != nil {
		t.Fatal(err)
	}
	if f.seenContext != ctx {
		t.Fatal("caller transaction context not forwarded")
	}
	if !near(f.updatedQuantity, 60) || !near(f.updatedCost, 2.8333) {
		t.Fatalf("wrong balance or weighted average: %v %v", f.updatedQuantity, f.updatedCost)
	}
	if f.writes != 2 {
		t.Fatalf("want balance + movement writes; got %d", f.writes)
	}
	if f.movement.Type != "entry" || f.movement.SourceType != "purchase_receipt" ||
		!near(f.movement.Delta, 50) || !near(f.movement.UnitCost, 3) ||
		!near(f.movement.ValueDelta, 150) || !near(f.movement.BalanceValue, 169.998) {
		t.Fatalf("wrong purchase ledger movement: %#v", f.movement)
	}
}

func TestPurchaseReturnReversesReceiptCostAndRejectsShortage(t *testing.T) {
	// 10 u at S/2 plus a wrong receipt of 10 u at S/4: correcting it restores S/2.
	f := &purchaseLedgerFake{balance: contracts.Balance{Quantity: 20, AverageUnitCost: 3}}
	ledger := NewPurchaseLedger(f)
	ctx := context.Background()
	err := ledger.ReturnPurchase(ctx, scope{}, contracts.PurchaseReturn{
		ItemID: "item", Quantity: 1, UnitsPerPresentation: 10, UnitCost: 40,
		Kind: "receipt_correction", ReturnID: "return-1",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !near(f.updatedQuantity, 10) || !near(f.updatedCost, 2) ||
		!near(f.movement.Delta, -10) || !near(f.movement.UnitCost, 4) ||
		!near(f.movement.ValueDelta, -40) || !near(f.movement.BalanceValue, 20) ||
		f.movement.Type != "receipt_correction" || f.movement.SourceType != "purchase_return" {
		t.Fatalf("wrong return balance or movement: %#v, balance %f/%f", f.movement, f.updatedQuantity, f.updatedCost)
	}
	f.writes = 0
	err = ledger.ReturnPurchase(ctx, scope{}, contracts.PurchaseReturn{
		ItemID: "item", Quantity: 3, UnitsPerPresentation: 10, UnitCost: 40,
		Kind: "supplier_return", ReturnID: "return-2",
	})
	if !errors.Is(err, contracts.ErrInsufficientStock) || f.writes != 0 {
		t.Fatalf("shortage must reject without writes: err=%v writes=%d", err, f.writes)
	}
}

func TestPurchaseReturnNeverLeavesNegativeValue(t *testing.T) {
	// Stock consumed at average leaves less value than the receipt carried.
	f := &purchaseLedgerFake{balance: contracts.Balance{Quantity: 4, AverageUnitCost: 1}}
	err := NewPurchaseLedger(f).ReturnPurchase(context.Background(), scope{}, contracts.PurchaseReturn{
		ItemID: "item", Quantity: 2, UnitsPerPresentation: 1, UnitCost: 5,
		Kind: "supplier_return", ReturnID: "return-1",
	})
	if err != nil {
		t.Fatal(err)
	}
	if !near(f.updatedQuantity, 2) || !near(f.updatedCost, 0) || !near(f.movement.BalanceValue, 0) || !near(f.movement.ValueDelta, -4) {
		t.Fatalf("value must floor at zero: %#v, balance %f/%f", f.movement, f.updatedQuantity, f.updatedCost)
	}
	f = &purchaseLedgerFake{balance: contracts.Balance{Quantity: 2, AverageUnitCost: 1.5}}
	if err = NewPurchaseLedger(f).ReturnPurchase(context.Background(), scope{}, contracts.PurchaseReturn{
		ItemID: "item", Quantity: 2, UnitsPerPresentation: 1, UnitCost: 5, Kind: "supplier_return", ReturnID: "return-2",
	}); err != nil {
		t.Fatal(err)
	}
	if !near(f.updatedQuantity, 0) || !near(f.updatedCost, 1.5) || !near(f.movement.BalanceValue, 0) {
		t.Fatalf("empty balance keeps its last average: %#v, balance %f/%f", f.movement, f.updatedQuantity, f.updatedCost)
	}
}

func TestPurchaseLedgerPropagatesMovementFailuresForCallerRollback(t *testing.T) {
	f := &purchaseLedgerFake{movementErr: errors.New("movement failed")}
	ledger := NewPurchaseLedger(f)
	err := ledger.ReceivePurchase(context.Background(), scope{}, contracts.PurchaseReceipt{
		ItemID: "item", Quantity: 1, UnitsPerPresentation: 1, UnitCost: 2, ReceiptID: "receipt",
	})
	if !errors.Is(err, f.movementErr) {
		t.Fatalf("caller must receive persistence error for transaction rollback: %v", err)
	}
}

// Una línea de recepción o devolución ya aplicada es una repetición: no cambia
// saldo ni Kárdex. Otra línea del mismo documento, o la devolución después de
// la recepción, siguen aplicándose.
func TestPurchaseLedgerTreatsRepeatedLineAsReplay(t *testing.T) {
	f := &purchaseLedgerFake{current: 2, average: 10}
	ledger := NewPurchaseLedger(f)
	receipt := contracts.PurchaseReceipt{ItemID: "item", ReceiptID: "receipt", LineID: "line-1", Quantity: 3, UnitsPerPresentation: 1, UnitCost: 10}
	if err := ledger.ReceivePurchase(context.Background(), scope{}, receipt); err != nil {
		t.Fatal(err)
	}
	if f.writes != 2 || f.movement.SourceLine != "line-1" || f.updatedQuantity != 5 {
		t.Fatalf("first receipt line: %#v", f)
	}
	if err := ledger.ReceivePurchase(context.Background(), scope{}, receipt); err != nil || f.writes != 2 {
		t.Fatalf("repeated receipt line must be a replay: writes=%d err=%v", f.writes, err)
	}
	receipt.LineID = "line-2"
	if err := ledger.ReceivePurchase(context.Background(), scope{}, receipt); err != nil || f.writes != 4 {
		t.Fatalf("another line of the same receipt must apply: writes=%d err=%v", f.writes, err)
	}
	f.balance = contracts.Balance{Quantity: 8, AverageUnitCost: 10}
	back := contracts.PurchaseReturn{ItemID: "item", ReturnID: "return", LineID: "receipt-line", Kind: "supplier_return", Quantity: 1, UnitsPerPresentation: 1, UnitCost: 10}
	if err := ledger.ReturnPurchase(context.Background(), scope{}, back); err != nil || f.writes != 6 {
		t.Fatalf("return after receipt must apply: writes=%d err=%v", f.writes, err)
	}
	if err := ledger.ReturnPurchase(context.Background(), scope{}, back); err != nil || f.writes != 6 {
		t.Fatalf("repeated return line must be a replay: writes=%d err=%v", f.writes, err)
	}
}
