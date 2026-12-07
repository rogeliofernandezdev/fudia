package domain

import "testing"

func TestSelectedProductsAndRemainingQuantities(t *testing.T) {
	available := []PayableItem{{OrderItemID: "rice", Name: "Arroz con pollo", Qty: "2.00", UnitPrice: "20.00"}, {OrderItemID: "drink", Name: "Chicha morada", Qty: "1.00", UnitPrice: "5.00"}}
	available, err := RemainingPaymentItems(available, nil)
	if err != nil {
		t.Fatal(err)
	}
	selected := []PaymentItemInput{{OrderItemID: "rice", Qty: "1"}, {OrderItemID: "drink", Qty: "1"}}
	first, err := SelectPaymentItems(available, selected, "25.00")
	if err != nil || len(first) != 2 {
		t.Fatalf("selection: %+v %v", first, err)
	}
	remaining, err := RemainingPaymentItems(available, []PaymentView{{Amount: "25.00", NetAmount: "25.00", Items: first}})
	if err != nil || remaining[0].RemainingQty != "1.00" || remaining[1].RemainingQty != "0.00" {
		t.Fatalf("remaining: %+v %v", remaining, err)
	}
	if _, err := SelectPaymentItems(remaining, selected, "25"); err == nil {
		t.Fatal("already paid drink was accepted")
	}
	for _, invalid := range [][]PaymentItemInput{{{OrderItemID: "other", Qty: "1"}}, {{OrderItemID: "rice", Qty: "3"}}, {{OrderItemID: "rice", Qty: "-1"}}, {{OrderItemID: "rice", Qty: "1/2"}}, {{OrderItemID: "rice", Qty: "0.001"}}, {{OrderItemID: "rice", Qty: "1"}, {OrderItemID: "rice", Qty: "1"}}} {
		if _, err := SelectPaymentItems(available, invalid, "20"); err == nil {
			t.Fatalf("invalid selection accepted: %+v", invalid)
		}
	}
	if _, err := SelectPaymentItems(available, selected, "24.99"); err == nil {
		t.Fatal("client amount changed the server total")
	}
	if _, err := RemainingPaymentItems(available, []PaymentView{{Amount: "10", NetAmount: "10"}}); err != ErrUnallocatedPayments {
		t.Fatalf("legacy amount must remain unallocated: %v", err)
	}
	restored, err := RemainingPaymentItems(available, []PaymentView{{Amount: "25", NetAmount: "0", Items: first}})
	if err != nil || restored[0].RemainingQty != "2.00" {
		t.Fatal("full refund did not release quantities")
	}
}
func TestFractionalPaymentItemsPreserveCents(t *testing.T) {
	available := []PayableItem{{OrderItemID: "line", Name: "Producto", Qty: "1.00", RemainingQty: "1.00", UnitPrice: "0.03"}}
	first, err := SelectPaymentItems(available, []PaymentItemInput{{OrderItemID: "line", Qty: "0.5"}}, "0.02")
	if err != nil {
		t.Fatal(err)
	}
	available, err = RemainingPaymentItems(available, []PaymentView{{Amount: "0.02", NetAmount: "0.02", Items: first}})
	if err != nil {
		t.Fatal(err)
	}
	last, err := SelectPaymentItems(available, []PaymentItemInput{{OrderItemID: "line", Qty: "0.5"}}, "0.01")
	if err != nil || last[0].LineTotal != "0.01" {
		t.Fatalf("lost cent in split: %+v %v", last, err)
	}
}
