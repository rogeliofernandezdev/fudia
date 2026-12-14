package contracts

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type ExternalBeneficiaryInput struct {
	Name   string `json:"name"`
	TaxID  string `json:"taxId"`
	Email  string `json:"email"`
	Phone  string `json:"phone"`
	Active *bool  `json:"active,omitempty"`
}
type BeneficiaryDirectory interface {
	RegisterBeneficiaryInTx(context.Context, requestscope.Scope, ExternalBeneficiaryInput) (string, error)
	UpdateBeneficiaryInTx(context.Context, requestscope.Scope, string, ExternalBeneficiaryInput) (string, error)
}
