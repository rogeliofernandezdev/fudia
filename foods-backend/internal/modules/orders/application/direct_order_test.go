package application

import (
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/orders/domain"
)

func TestOrderRequiresPreparation(t *testing.T) {
	cases := []struct {
		name  string
		items []domain.OrderServiceItem
		want  bool
	}{
		{"empty_defaults_true", nil, true},
		{"direct_only_skips_preparation", []domain.OrderServiceItem{{Destination: "direct"}, {Destination: "direct"}}, false},
		{"mixed_direct_and_kitchen_requires_preparation", []domain.OrderServiceItem{{Destination: "direct"}, {Destination: "kitchen"}}, true},
		{"bar_only_requires_preparation", []domain.OrderServiceItem{{Destination: "bar"}}, true},
	}
	for _, tc := range cases {
		if got := orderRequiresPreparation(tc.items); got != tc.want {
			t.Fatalf("%s: got %v, want %v", tc.name, got, tc.want)
		}
	}
}
