package domain

// FiscalRequestInput asks for an electronic document on the payment that
// settles the account or its selected products; "none" (or omitted) issues nothing.
type FiscalRequestInput struct {
	DocumentType string `json:"documentType"`
	Customer     struct {
		DocumentType   string `json:"documentType"`
		DocumentNumber string `json:"documentNumber"`
		Name           string `json:"name"`
		Address        string `json:"address"`
	} `json:"customer"`
}

type PaymentInput struct {
	Items     []PaymentItemInput  `json:"items,omitempty"`
	Fiscal    *FiscalRequestInput `json:"fiscal,omitempty"`
	ShiftID   string              `json:"shiftId,omitempty"`
	Tip       *TipInput           `json:"tip,omitempty"`
	OrderID   string              `json:"orderId"`
	Method    string              `json:"method"`
	Amount    float64             `json:"amount"`
	Reference string              `json:"reference"`
	// DepositPaymentID descuenta de la cuenta una garantía de reserva cobrada.
	DepositPaymentID string `json:"depositPaymentId,omitempty"`
}

type RefundInput struct {
	Amount float64 `json:"amount"`
	Reason string  `json:"reason"`
	Note   string  `json:"note"`
}

type PaymentWithBenefitInput struct {
	PaymentInput
	Benefit BenefitInput `json:"benefit"`
}

type PaymentBatchInput struct {
	Fiscal   *FiscalRequestInput `json:"fiscal,omitempty"`
	ShiftID  string              `json:"shiftId,omitempty"`
	OrderID  string              `json:"orderId"`
	Payments []PaymentLine       `json:"payments"`
}

type PaymentLine struct {
	Tip       *TipInput `json:"tip,omitempty"`
	Method    string    `json:"method"`
	Amount    float64   `json:"amount"`
	Reference string    `json:"reference"`
}
