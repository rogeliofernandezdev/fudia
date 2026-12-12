package livestate

import (
	"slices"
	"testing"
)

func TestMutableModalSourcesAreProjectedWithTheirDependencies(t *testing.T) {
	for _, tc := range []struct{ path, topic string }{
		{"/v1/admin/customers", "customers"},
		{"/v1/admin/customers/customer", "payments"},
		{"/v1/admin/cash-users/options", "access"},
		{"/v1/admin/cash-shifts/shift/report", "payments"},
		{"/v1/admin/purchase-receipts/receipt", "purchases"},
		{"/v1/admin/pay-notifications/payment", "pay"},
		{"/v1/admin/locations/local/pay-devices/pairing/code", "pay"},
		{"/v1/admin/subscription", "access"},
		{"/v1/admin/organization/profile", "catalog"},
	} {
		if !slices.Contains(Topics(tc.path), tc.topic) {
			t.Errorf("%s does not subscribe to %s", tc.path, tc.topic)
		}
	}
	if got := ThrottleMilliseconds("/v1/admin/cash-shifts/shift/report"); got != 5000 {
		t.Fatalf("cash report needs grouped projections, got %d", got)
	}
}
