package application

import (
	"context"
	"strconv"

	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
	einvoicing "github.com/foods-platform/foods-backend/internal/modules/einvoicing/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

// WithFiscal enables electronic documents at checkout. Without it, a payment
// that asks for a document is rejected and every other payment is unchanged.
func (a *Payments) WithFiscal(issuer einvoicing.Issuer) *Payments { a.fiscal = issuer; return a }

func fiscalWanted(in *domain.FiscalRequestInput) bool {
	return in != nil && in.DocumentType != "" && in.DocumentType != einvoicing.DocumentNone
}

// requestFiscal runs inside the payment transaction, after the payment is
// stored: a rejected document request rolls the whole payment back. Selected
// products produce one document per charge; amount-only payments settle the order.
type fiscalPayment struct {
	ID     string
	Items  []domain.PaymentItem
	Amount float64
}

func (a *Payments) requestFiscal(ctx context.Context, s scope, orderID string, in *domain.FiscalRequestInput, settles bool, payment ...fiscalPayment) (*domain.FiscalDocumentRef, error) {
	if !fiscalWanted(in) {
		return nil, nil
	}
	itemized := len(payment) > 0 && len(payment[0].Items) > 0
	if !settles && !itemized {
		return nil, paymentFailure(apperror.Conflict, "fiscal_requires_full_payment", "Elige el comprobante en el cobro que completa la cuenta.")
	}
	if a.fiscal == nil {
		return nil, paymentFailure(apperror.Conflict, "einvoicing_not_enabled", "La facturación electrónica no está activa para este local.")
	}
	request := einvoicing.FiscalRequest{DocumentType: in.DocumentType, Customer: einvoicing.Customer{
		DocumentType: in.Customer.DocumentType, DocumentNumber: in.Customer.DocumentNumber, Name: in.Customer.Name, Address: in.Customer.Address,
	}}
	if itemized {
		p := payment[0]
		request.Charge = &einvoicing.ChargeSource{PaymentID: p.ID, Total: strconv.FormatFloat(p.Amount, 'f', 2, 64)}
		for _, item := range p.Items {
			request.Charge.Items = append(request.Charge.Items, einvoicing.ChargeItem{Name: item.Name, Qty: item.Qty, UnitPrice: item.UnitPrice, LineTotal: item.LineTotal})
		}
	}
	ref, err := a.fiscal.Request(ctx, s, orderID, request)
	if err != nil {
		return nil, err
	}
	return &domain.FiscalDocumentRef{ID: ref.ID, DocumentType: ref.DocumentType, Label: ref.Label, Number: ref.Number, Status: ref.Status}, nil
}

// orderFiscalDocument tells reprints which document was delivered: the
// electronic one when the order has it, the payment ticket otherwise.
func (a *Payments) orderFiscalDocument(ctx context.Context, s scope, orderID string) (*domain.FiscalDocumentRef, error) {
	if a.fiscal == nil {
		return nil, nil
	}
	ref, err := a.fiscal.OrderDocument(ctx, s, orderID)
	if err != nil || ref == nil {
		return nil, err
	}
	return &domain.FiscalDocumentRef{ID: ref.ID, DocumentType: ref.DocumentType, Label: ref.Label, Number: ref.Number, Status: ref.Status}, nil
}

func (a *Payments) dispatchFiscal(ref *domain.FiscalDocumentRef) {
	if ref != nil && a.fiscal != nil {
		a.fiscal.Dispatch(ref.ID)
	}
}
