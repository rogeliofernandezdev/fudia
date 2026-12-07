package domain

import (
	"testing"
	"time"
)

func TestReservationInputRequiresFutureStart(t *testing.T) {
	for _, delta := range []time.Duration{-24 * time.Hour, -4 * time.Minute, -time.Second, 0, time.Minute} {
		t.Run(delta.String(), func(t *testing.T) {
			in := ReservationInput{CustomerName: "Ana", StartsAt: time.Now().Add(delta).Format(time.RFC3339Nano), Guests: 2}
			if _, ok := ParseReservationInput(&in); ok != (delta > 0) {
				t.Errorf("delta=%s: accepted=%t, want %t", delta, ok, delta > 0)
			}
		})
	}
}

func TestReservationEditRequiresFuturePendingOrConfirmed(t *testing.T) {
	now := time.Date(2030, 12, 7, 17, 0, 0, 0, time.UTC)
	for _, status := range []string{"pending", "confirmed", "seated", "attended", "cancelled", "no_show"} {
		for _, delta := range []time.Duration{-time.Second, 0, time.Second} {
			want := (status == "pending" || status == "confirmed") && delta > 0
			if got := CanEditReservation(status, now.Add(delta), now); got != want {
				t.Errorf("status=%s delta=%s: got %t want %t", status, delta, got, want)
			}
		}
	}
}

func TestReservationCalendarRangeIsBoundedAndStrict(t *testing.T) {
	for _, input := range [][2]string{{"2026-12-01", "2026-12-02"}, {"2026-11-30", "2027-01-11"}, {"2028-02-28", "2028-03-01"}} {
		if !ValidReservationCalendarRange(input[0], input[1]) {
			t.Errorf("valid calendar interval rejected: %v", input)
		}
	}
	for _, input := range [][2]string{{"", ""}, {"2026-12-01", ""}, {"2026-02-30", "2026-03-02"}, {"2026-12-01", "2026-12-01"}, {"2026-12-02", "2026-12-01"}, {"2026-11-30", "2027-01-12"}, {"2026-12-01T00:00:00Z", "2026-12-02"}} {
		if ValidReservationCalendarRange(input[0], input[1]) {
			t.Errorf("invalid calendar interval accepted: %v", input)
		}
	}
}

func TestReservationDepositIsOptionalWithTwoDecimals(t *testing.T) {
	for _, value := range []string{"0", "0.00", "50", "50.5", "1234567890.99"} {
		if !ValidDepositAmount(value) {
			t.Fatalf("%q must be a valid deposit", value)
		}
	}
	for _, value := range []string{"-1", "50.555", "abc", "", "12345678901"} {
		if ValidDepositAmount(value) {
			t.Fatalf("%q must be rejected", value)
		}
	}
	blank := "  "
	in := ReservationInput{CustomerName: "Ana", StartsAt: "2999-01-01T20:00:00Z", Guests: 2, DepositAmount: &blank}
	if _, ok := ParseReservationInput(&in); !ok || *in.DepositAmount != "0" {
		t.Fatalf("blank deposit means no cost: %v", *in.DepositAmount)
	}
	tolerance := 241
	in = ReservationInput{CustomerName: "Ana", StartsAt: "2999-01-01T20:00:00Z", Guests: 2, ToleranceMinutes: &tolerance}
	if _, ok := ParseReservationInput(&in); ok {
		t.Fatal("tolerance above 240 must be rejected")
	}
}
