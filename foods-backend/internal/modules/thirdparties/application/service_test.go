package application

import (
	"context"
	"errors"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/thirdparties/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type registrationAuthorizer struct{}

func (registrationAuthorizer) Authorize(context.Context, requestscope.Scope, string) error {
	return nil
}

func TestFiscalDocumentRequiredBeforeWritingCompany(t *testing.T) {
	service := New(nil, nil, registrationAuthorizer{}, nil)
	ids := []string{"00000000-0000-0000-0000-000000000001"}
	for _, id := range []string{"", ids[0]} {
		for _, number := range []string{"", "   "} {
			for _, legacyConfirmation := range []bool{false, true} {
				_, err := service.Save(context.Background(), requestscope.Scope{}, id, domain.CompanyInput{
					Document: domain.Document{Number: number}, Name: "Servicios Costa Verde",
					TypeIDs: &ids, Version: "1", ConfirmWithoutDocument: legacyConfirmation,
				})
				var invalid *apperror.Error
				if !errors.As(err, &invalid) || invalid.Kind != apperror.Invalid || invalid.Message != "Ingresa el documento fiscal de la empresa." {
					t.Fatalf("id=%q number=%q oldConfirmation=%v: expected required document, got %v", id, number, legacyConfirmation, err)
				}
			}
		}
	}
}
