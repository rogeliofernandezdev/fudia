package domain

import "testing"

func TestBenefitsExactAmounts(t *testing.T) {
	cost := "36.000000"
	source := []BenefitSourceLine{{ID: "a", Name: "Leche de tigre", Qty: "2", UnitPrice: "30", TotalCost: &cost}, {ID: "b", Name: "Ceviche", Qty: "1", UnitPrice: "40"}}
	for _, tc := range []struct {
		name, kind, qty, percentage, want string
		all                               bool
	}{
		{"whole order", "discount", "", "20", "20.00", true},
		{"one unit", "discount", "1", "20", "6.00", false},
		{"courtesy unit", "courtesy", "1", "0", "30.00", false},
		{"whole courtesy", "courtesy", "", "0", "100.00", true},
		{"zero rate", "discount", "1", "0", "0.00", false},
		{"full discount", "discount", "2", "100", "60.00", false},
	} {
		t.Run(tc.name, func(t *testing.T) {
			in := BenefitInput{Kind: tc.kind, All: tc.all}
			if !tc.all {
				in.Items = []PaymentItemInput{{OrderItemID: "a", Qty: tc.qty}}
			}
			got, err := CalculateBenefit(source, in, tc.percentage)
			if err != nil || got.Amount != tc.want {
				t.Fatalf("%+v %v", got, err)
			}
			if got.Lines[0].Cost == nil {
				t.Fatal("missing cost snapshot")
			}
		})
	}
	if *source[0].TotalCost != "36.000000" || source[0].Qty != "2" {
		t.Fatal("source mutated")
	}
}
func TestBenefitsRejectInvalidAndOverlappingQuantities(t *testing.T) {
	source := []BenefitSourceLine{{ID: "a", Qty: "2", UnitPrice: "30", UsedQty: "1"}}
	for _, picks := range [][]PaymentItemInput{
		{{OrderItemID: "a", Qty: "-1"}}, {{OrderItemID: "a", Qty: "0"}}, {{OrderItemID: "a", Qty: "2"}}, {{OrderItemID: "foreign", Qty: "1"}}, {{OrderItemID: "a", Qty: "1"}, {OrderItemID: "a", Qty: "1"}}, {{OrderItemID: "a", Qty: "0.001"}},
	} {
		if _, err := CalculateBenefit(source, BenefitInput{Kind: "discount", Items: picks}, "20"); err == nil {
			t.Fatalf("accepted %+v", picks)
		}
	}
	for _, rate := range []string{"-1", "101", "NaN", ""} {
		if _, err := CalculateBenefit(source, BenefitInput{Kind: "discount", All: true}, rate); err == nil {
			t.Fatalf("accepted %s", rate)
		}
	}
}
func TestBenefitFractionalRoundingAndUnknownCost(t *testing.T) {
	source := []BenefitSourceLine{{ID: "a", Qty: "1", UnitPrice: "0.05", UsedQty: "0.50"}}
	got, err := CalculateBenefit(source, BenefitInput{Kind: "courtesy", All: true}, "100")
	if err != nil || got.Amount != "0.02" || got.Lines[0].Cost != nil {
		t.Fatalf("%+v %v", got, err)
	}
}
func TestNormalizeBenefitGroup(t *testing.T) {
	valid, err := NormalizeBenefitGroup(BenefitGroupInput{Name: "  Delivery  ", Description: "  Motorizados  ", Percentage: "10.5", Active: true})
	if err != nil || valid.Name != "Delivery" || valid.Description != "Motorizados" || valid.Percentage != "10.50" {
		t.Fatalf("unexpected normalized group: %+v %v", valid, err)
	}
	for _, bad := range []BenefitGroupInput{
		{Name: " ", Percentage: "10"},
		{Name: "Negativo", Percentage: "-1"},
		{Name: "Excedido", Percentage: "100.01"},
		{Name: "Decimales", Percentage: "10.123"},
		{Name: "Texto", Percentage: "abc"},
	} {
		if _, err := NormalizeBenefitGroup(bad); err == nil {
			t.Fatalf("expected invalid group %+v to fail", bad)
		}
	}
}
