package contracts

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

// TableReservations participates in the order transaction. ClaimTable requires
// the table lock; CompleteTable follows completion of the account.
// A pending/confirmed reservation blocks a new account; a seated one owns it.
type TableReservations interface {
	ClaimTable(context.Context, requestscope.Scope, string, string) error
	CompleteTable(context.Context, requestscope.Scope, string) error
	TransferTable(context.Context, requestscope.Scope, string, string, string) error
}
