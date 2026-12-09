package contracts

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type Payable struct {
	NeedsReview     bool   `json:"needsReview"`
	ID              string `json:"id"`
	EmployeeID      string `json:"employeeId"`
	EmployeeName    string `json:"employeeName"`
	Kind            string `json:"kind"`
	From            string `json:"from"`
	To              string `json:"to"`
	Amount          int64  `json:"amount"`
	RequireApproval *bool  `json:"requireApproval"`
}
type Ledger interface {
	Payables(context.Context, requestscope.Scope) ([]Payable, error)
	LockPayable(context.Context, requestscope.Scope, string) (Payable, error)
}
type Payment struct {
	ID        string `json:"id"`
	PayableID string `json:"payableId"`
	Amount    int64  `json:"amount"`
	Method    string `json:"method"`
	Actor     string `json:"actor"`
	At        string `json:"at"`
}
type Balance struct {
	Payable
	Paid     int64     `json:"paid"`
	Pending  int64     `json:"pending"`
	Payments []Payment `json:"payments"`
}
type Finances interface {
	AttendanceBalances(context.Context, requestscope.Scope) ([]Balance, error)
}
