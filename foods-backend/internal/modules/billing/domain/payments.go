package domain

import "math/big"

type PaymentView struct {
	Items            []PaymentItem          `json:"items,omitempty"`
	ReceiptSummary   *PaymentReceiptSummary `json:"receiptSummary,omitempty"`
	ID               string                 `json:"id"`
	OrderID          string                 `json:"orderId"`
	OrderCode        string                 `json:"orderCode"`
	ShiftID          string                 `json:"shiftId"`
	CashRegisterName string                 `json:"cashRegisterName"`
	Method           string                 `json:"method"`
	MethodName       string                 `json:"methodName"`
	AffectsCash      bool                   `json:"affectsCash"`
	Amount           string                 `json:"amount"`
	RefundedAmount   string                 `json:"refundedAmount"`
	NetAmount        string                 `json:"netAmount"`
	Reference        string                 `json:"reference"`
	CreatedByName    string                 `json:"createdByName"`
	CreatedAt        string                 `json:"createdAt"`
	// FiscalDocument is set only on the payment that requested a document.
	FiscalDocument *FiscalDocumentRef `json:"fiscalDocument,omitempty"`
}

// FiscalDocumentRef identifies the electronic document requested at checkout.
type FiscalDocumentRef struct {
	ID           string `json:"id"`
	DocumentType string `json:"documentType"`
	Label        string `json:"label"`
	Number       string `json:"number"`
	Status       string `json:"status"`
}
type PosOrderSummary struct {
	WaiterID   string `json:"waiterId"`
	BillClosed bool   `json:"billClosed"`
	ID         string `json:"id"`
	Code       string `json:"code"`
	Channel    string `json:"channel"`
	// Origin es "counter" para la venta por mostrador; los productos se resumen
	// para que la bandeja de caja los muestre sin abrir el detalle.
	Origin          string   `json:"origin"`
	ItemsText       string   `json:"itemsText"`
	Status          string   `json:"status"`
	CustomerName    string   `json:"customerName"`
	TableName       string   `json:"tableName"`
	Total           string   `json:"total"`
	PaidAmount      string   `json:"paidAmount"`
	RemainingAmount string   `json:"remainingAmount"`
	PaymentStatus   string   `json:"paymentStatus"`
	PaymentMethods  []string `json:"paymentMethods"`
	CreatedAt       string   `json:"createdAt"`
	// PaidAt es el último cobro del pedido; nil sin cobros.
	PaidAt *string `json:"paidAt"`
}
type PaymentReceiptContext struct {
	OrganizationName string `json:"organizationName"`
	LegalName        string `json:"legalName"`
	TaxID            string `json:"taxId"`
	LocationName     string `json:"locationName"`
	Address          string `json:"address"`
	Phone            string `json:"phone"`
	Country          string `json:"country"`
	Timezone         string `json:"timezone"`
	Currency         string `json:"currency"`
	CurrencySymbol   string `json:"currencySymbol"`
	CurrencyPosition string `json:"currencyPosition"`
	CurrencyDecimals int    `json:"currencyDecimals"`
	// FiscalProfileID resolves the tax for the receipt summary; never exposed.
	FiscalProfileID string `json:"-"`
}

// PaymentReceiptSummary completes the non-fiscal sales note: the customer's
// document, the total split into taxed base and tax with the rate in force on
// the sale date, and the total in words. Tax fields stay empty when the tax
// cannot be resolved; the note then prints without the breakdown.
type PaymentReceiptSummary struct {
	CustomerDocumentType   string `json:"customerDocumentType"`
	CustomerDocumentNumber string `json:"customerDocumentNumber"`
	TaxName                string `json:"taxName"`
	TaxRate                string `json:"taxRate"`
	NetAmount              string `json:"netAmount"`
	TaxAmount              string `json:"taxAmount"`
	AmountInWords          string `json:"amountInWords"`
}

// SplitIncludedTax separates a tax-inclusive total into its taxed base and tax,
// rounding the base half up to cents so both always add up to the total.
func SplitIncludedTax(total, rate string) (string, string, bool) {
	t, okTotal := new(big.Rat).SetString(total)
	r, okRate := new(big.Rat).SetString(rate)
	if !okTotal || !okRate || r.Sign() < 0 || t.Sign() < 0 {
		return "", "", false
	}
	cents := new(big.Rat).Mul(new(big.Rat).Quo(t, new(big.Rat).Add(big.NewRat(1, 1), r)), big.NewRat(100, 1))
	whole := new(big.Int).Quo(new(big.Int).Add(new(big.Int).Mul(cents.Num(), big.NewInt(2)), cents.Denom()), new(big.Int).Mul(cents.Denom(), big.NewInt(2)))
	net := new(big.Rat).SetFrac(whole, big.NewInt(100))
	return net.FloatString(2), new(big.Rat).Sub(t, net).FloatString(2), true
}

func PaymentStatus(total, paid float64) string {
	if paid <= 0.00001 {
		return "pending"
	}
	if paid+0.00001 >= total {
		return "paid"
	}
	return "partial"
}
