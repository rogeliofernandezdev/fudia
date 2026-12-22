package application

import (
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/deliverycatalog/domain"
)

func TestSettlementDirection(t *testing.T) {
	n := func(v int64) *int64 { return &v }
	lines := []domain.ExternalOrderLine{{Quantity: 1, UnitMinor: n(2300)}}
	for _, tc := range []struct {
		name         string
		amounts      domain.ExternalAmounts
		want         *int64
		platformOwes bool
	}{
		{"charged at the restaurant", domain.ExternalAmounts{RestaurantCollectMinor: n(2300), RestaurantReceivableMinor: n(2029), CommissionMinor: n(230), CommissionTaxMinor: n(41)}, n(271), false},
		{"paid in the app", domain.ExternalAmounts{RestaurantCollectMinor: n(0), RestaurantReceivableMinor: n(2029), CommissionMinor: n(230), CommissionTaxMinor: n(41)}, n(2029), true},
		{"paid in the app without a net amount", domain.ExternalAmounts{RestaurantCollectMinor: n(0)}, nil, true},
		{"paid in the app with inconsistent amounts", domain.ExternalAmounts{RestaurantCollectMinor: n(0), RestaurantReceivableMinor: n(2300), CommissionMinor: n(230), CommissionTaxMinor: n(41)}, nil, true},
		{"unknown collection", domain.ExternalAmounts{RestaurantReceivableMinor: n(2029), CommissionMinor: n(230), CommissionTaxMinor: n(41)}, nil, false},
	} {
		entry := domain.SettlementEntry{Amounts: tc.amounts, Lines: lines}
		estimate(&entry)
		if entry.PlatformOwes != tc.platformOwes || (entry.EstimatedMinor == nil) != (tc.want == nil) || tc.want != nil && *entry.EstimatedMinor != *tc.want {
			t.Fatalf("%s: %+v", tc.name, entry)
		}
	}
}
