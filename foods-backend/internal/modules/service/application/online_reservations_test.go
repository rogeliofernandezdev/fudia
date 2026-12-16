package application

import "testing"

func TestOnlineReservationDurationValidation(t *testing.T) {
	got, err := onlineReservationDuration(0)
	if err != nil || got != onlineReservationDurationMinutes {
		t.Fatalf("default duration: got=%d err=%v", got, err)
	}
	for _, valid := range []int{15, 60, 90, 120, 360} {
		got, err = onlineReservationDuration(valid)
		if err != nil || got != valid {
			t.Fatalf("valid duration %d: got=%d err=%v", valid, got, err)
		}
	}
	for _, invalid := range []int{-10, 14, 361, 600} {
		if _, err := onlineReservationDuration(invalid); err == nil {
			t.Fatalf("expected invalid duration error for %d", invalid)
		}
	}
}
