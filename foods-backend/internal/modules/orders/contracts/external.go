package contracts

import (
	"context"

	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type ExternalPickupLine struct {
	ProductID string
	Quantity  int
	UnitMinor int64
	Note      string
}

// ExternalPickup describes the goods payable at the restaurant. Marketplace
// charges and receivables are recorded by the integration that owns the order.
type ExternalPickup struct {
	Reference    string
	CustomerName string
	Notes        string
	Lines        []ExternalPickupLine
	BeforeCommit BeforeCommit `json:"-"`
}

type ExternalPickupWriter interface {
	CreateExternalPickup(context.Context, requestscope.Scope, ExternalPickup) (Order, error)
	CancelExternalPickup(context.Context, requestscope.Scope, string, BeforeCommit) (Order, error)
}
