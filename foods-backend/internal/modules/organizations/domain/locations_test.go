package domain

import "testing"

func TestValidateLocationInputPreNoticeMinutes(t *testing.T) {
	base := func(minutes *int) LocationInput {
		return LocationInput{
			Name:                        "Sede Central",
			Code:                        "SC01",
			Address:                     "Av. Pardo 123",
			Timezone:                    "America/Lima",
			FiscalProfileID:             "00000000-0000-0000-0000-000000000001",
			ReservationPreNoticeMinutes: minutes,
		}
	}
	intPtr := func(v int) *int { return &v }
	for _, valid := range []*int{nil, intPtr(0), intPtr(30), intPtr(240)} {
		in := base(valid)
		if !ValidateLocationInput(&in) {
			t.Fatalf("expected valid pre-notice %v", valid)
		}
	}
	for _, invalid := range []*int{intPtr(-1), intPtr(241)} {
		in := base(invalid)
		if ValidateLocationInput(&in) {
			t.Fatalf("expected invalid pre-notice %v", *invalid)
		}
	}
}
