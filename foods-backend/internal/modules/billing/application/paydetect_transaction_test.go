package application

import (
	"context"
	"errors"
	"testing"

	contracts "github.com/foods-platform/foods-backend/internal/modules/billing/contracts"
)

func TestPayDetectLinkParticipatesInPaymentTransaction(t *testing.T) {
	for _, fail := range []bool{false, true} {
		tx := &paymentProjectionTx{}
		repo := &paymentProjectionRepo{}
		service := NewPayments(repo, paymentProjectionWork{tx}, nil, paymentProjectionMethods{}, paymentProjectionOrders{}).
			WithAuthorization(collectionPermissions{allowed: map[string]bool{"cash.manage": true}})
		called := false
		linkError := errors.New("notification link rejected")
		out, err := service.PayRegister(context.Background(), scope{OrganizationID: "org", LocationID: "loc", UserID: "user"}, contracts.PayRegisterInput{
			OrderID: "order-1", Method: "card", Amount: 10,
			Confirm: func(ctx context.Context, payment contracts.PayRegisterResult) error {
				called = true
				if tx.committed || ctx != tx.ctx || ctx.Value(paymentProjectionKey{}) != true || payment.PaymentID != "payment-1" {
					t.Fatal("link outside charge transaction")
				}
				if fail {
					return linkError
				}
				return nil
			},
		})
		if !called || tx.committed == fail || !tx.rolledBack {
			t.Fatalf("called=%v committed=%v rollback=%v err=%v", called, tx.committed, tx.rolledBack, err)
		}
		if fail && !errors.Is(err, linkError) {
			t.Fatalf("link error lost: %v", err)
		}
		if !fail && (err != nil || out.PaymentID != "payment-1") {
			t.Fatalf("out=%+v err=%v", out, err)
		}
	}
}
