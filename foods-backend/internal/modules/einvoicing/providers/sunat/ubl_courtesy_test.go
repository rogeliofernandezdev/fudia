package sunat

import (
	"math/big"
	"strings"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/einvoicing/domain"
	"github.com/foods-platform/foods-backend/internal/modules/einvoicing/ports"
)

func TestBuildInvoiceWithPartialAndFullCourtesy(t *testing.T) {
	components := []domain.TaxComponent{{Code: "IGV", Name: "IGV", Rate: "0.180000"}}

	t.Run("partial courtesy emits onerous and gratuitous lines", func(t *testing.T) {
		breakdown, err := domain.Compute([]domain.SourceLine{
			{Description: "Leche de tigre", UnitCode: "NIU", Quantity: big.NewRat(1, 1), UnitPrice: big.NewRat(30, 1)},
			{Description: "Leche de tigre", UnitCode: "NIU", Quantity: big.NewRat(1, 1), UnitPrice: big.NewRat(30, 1), Free: true},
		}, components, big.NewRat(30, 1))
		if err != nil {
			t.Fatalf("compute partial courtesy: %v", err)
		}
		if breakdown.Total != "30.00" || breakdown.FreeTotal == "" {
			t.Fatalf("unexpected breakdown: %+v", breakdown)
		}
		doc := buildInvoice(ports.Document{
			FormattedNumber:    "B001-00000001",
			IssueDate:          "2026-12-13",
			FiscalCode:         "03",
			Currency:           "PEN",
			CustomerFiscalCode: "1",
			Issuer:             ports.Issuer{TaxID: "20123456789", LegalName: "Restaurante Demo SAC"},
			Customer:           domain.Customer{DocumentNumber: "12345678", Name: "Cliente Demo"},
			Breakdown:          breakdown,
		})
		xml, err := doc.WriteToString()
		if err != nil {
			t.Fatal(err)
		}
		for _, want := range []string{
			`<cbc:PriceTypeCode>01</cbc:PriceTypeCode>`,
			`<cbc:PriceTypeCode>02</cbc:PriceTypeCode>`,
			`<cbc:TaxExemptionReasonCode>15</cbc:TaxExemptionReasonCode>`,
			`<cbc:ID>9996</cbc:ID>`,
			`<cbc:Name>GRA</cbc:Name>`,
			`<cbc:PayableAmount currencyID="PEN">30.00</cbc:PayableAmount>`,
		} {
			if !strings.Contains(xml, want) {
				t.Fatalf("expected XML to contain %s\n%s", want, xml)
			}
		}
		if strings.Contains(xml, `languageLocaleID="1002"`) {
			t.Fatalf("partial courtesy should not include 1002 full-gratuitous legend")
		}
	})

	t.Run("full courtesy emits 0.00 payable and legend 1002", func(t *testing.T) {
		breakdown, err := domain.Compute([]domain.SourceLine{
			{Description: "Leche de tigre", UnitCode: "NIU", Quantity: big.NewRat(2, 1), UnitPrice: big.NewRat(30, 1), Free: true},
		}, components, big.NewRat(0, 1))
		if err != nil {
			t.Fatalf("compute full courtesy: %v", err)
		}
		if breakdown.Total != "0.00" || breakdown.FreeTotal == "" {
			t.Fatalf("unexpected breakdown: %+v", breakdown)
		}
		doc := buildInvoice(ports.Document{
			FormattedNumber:    "B001-00000002",
			IssueDate:          "2026-12-13",
			FiscalCode:         "03",
			Currency:           "PEN",
			CustomerFiscalCode: "1",
			Issuer:             ports.Issuer{TaxID: "20123456789", LegalName: "Restaurante Demo SAC"},
			Customer:           domain.Customer{DocumentNumber: "12345678", Name: "Cliente Demo"},
			Breakdown:          breakdown,
		})
		xml, err := doc.WriteToString()
		if err != nil {
			t.Fatal(err)
		}
		for _, want := range []string{
			`languageLocaleID="1002"`,
			`TRANSFERENCIA GRATUITA DE UN BIEN Y/O SERVICIO PRESTADO GRATUITAMENTE`,
			`<cbc:PayableAmount currencyID="PEN">0.00</cbc:PayableAmount>`,
			`<cbc:PriceAmount currencyID="PEN">0.00</cbc:PriceAmount>`,
		} {
			if !strings.Contains(xml, want) {
				t.Fatalf("expected XML to contain %s\n%s", want, xml)
			}
		}
	})
}
