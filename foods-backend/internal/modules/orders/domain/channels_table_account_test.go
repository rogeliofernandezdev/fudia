package domain

import "testing"

// Los pedidos QR con mesa siguen la cuenta de mesa; recojo, delivery y
// mostrador siguen cobrando antes de entregar.
func TestTableAccountCoversSalonAndQRTableOrders(t *testing.T) {
	cases := []struct {
		channel, table string
		want           bool
	}{
		{"salon", "mesa-1", true},
		{"whatsapp", "mesa-2", true},
		{"whatsapp", "", false},
		{"recojo", "", false},
		{"delivery", "", false},
		{"mostrador", "", false},
	}
	for _, tc := range cases {
		if got := TableAccount(tc.channel, tc.table); got != tc.want {
			t.Fatalf("%s/%q: got %v", tc.channel, tc.table, got)
		}
	}
}
