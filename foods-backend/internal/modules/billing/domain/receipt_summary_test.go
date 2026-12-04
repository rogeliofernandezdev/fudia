package domain

import "testing"

func TestSplitIncludedTax(t *testing.T) {
	cases := []struct{ total, rate, net, tax string }{
		{"30.00", "0.105000", "27.15", "2.85"},
		{"118.00", "0.18", "100.00", "18.00"},
		{"0.00", "0.18", "0.00", "0.00"},
		{"10.00", "0", "10.00", "0.00"},
	}
	for _, c := range cases {
		net, tax, ok := SplitIncludedTax(c.total, c.rate)
		if !ok || net != c.net || tax != c.tax {
			t.Fatalf("%s @ %s: got %s + %s (%v), want %s + %s", c.total, c.rate, net, tax, ok, c.net, c.tax)
		}
	}
	if _, _, ok := SplitIncludedTax("abc", "0.18"); ok {
		t.Fatal("invalid total must fail")
	}
}
