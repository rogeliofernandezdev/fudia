package contracts

import (
	"context"

	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type LegacyInput struct {
	Name   string `json:"name"`
	TaxID  string `json:"taxId"`
	Email  string `json:"email"`
	Phone  string `json:"phone"`
	Active *bool  `json:"active"`
}

type LegacyDirectory interface {
	SaveLegacyInTx(context.Context, requestscope.Scope, string, LegacyInput) (string, error)
}
