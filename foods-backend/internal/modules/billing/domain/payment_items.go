package domain

import (
	"errors"
	"math/big"
	"regexp"
)

type PaymentItemInput struct {
	OrderItemID string `json:"orderItemId"`
	Qty         string `json:"qty"`
}
type PaymentItem struct {
	OrderItemID string `json:"orderItemId"`
	Name        string `json:"name"`
	Qty         string `json:"qty"`
	UnitPrice   string `json:"unitPrice"`
	LineTotal   string `json:"lineTotal"`
}
type PayableItem struct {
	Segments     []PaymentPriceSegment `json:"segments,omitempty"`
	OrderItemID  string                `json:"orderItemId"`
	Name         string                `json:"name"`
	Qty          string                `json:"qty"`
	RemainingQty string                `json:"remainingQty"`
	UnitPrice    string                `json:"unitPrice"`
}

// Discounted units are allocated before regular units; courtesy units are not payable.
type PaymentPriceSegment struct {
	Qty    string `json:"qty"`
	Amount string `json:"amount"`
}

func PaymentItemValue(item PayableItem, qty *big.Rat) (*big.Rat, error) {
	if len(item.Segments) == 0 {
		price, ok := new(big.Rat).SetString(item.UnitPrice)
		if !ok {
			return nil, ErrInvalidPaymentItems
		}
		v, _ := new(big.Rat).SetString(new(big.Rat).Mul(qty, price).FloatString(2))
		return v, nil
	}
	left := new(big.Rat).Set(qty)
	total := new(big.Rat)
	for _, segment := range item.Segments {
		q, ok := new(big.Rat).SetString(segment.Qty)
		if !ok || q.Sign() <= 0 {
			return nil, ErrInvalidPaymentItems
		}
		amount, ok := new(big.Rat).SetString(segment.Amount)
		if !ok || amount.Sign() < 0 {
			return nil, ErrInvalidPaymentItems
		}
		take := new(big.Rat).Set(left)
		if take.Cmp(q) > 0 {
			take.Set(q)
		}
		if take.Sign() > 0 {
			value, _ := new(big.Rat).SetString(new(big.Rat).Quo(new(big.Rat).Mul(amount, take), q).FloatString(2))
			total.Add(total, value)
			left.Sub(left, take)
		}
	}
	if left.Sign() != 0 {
		return nil, ErrInvalidPaymentItems
	}
	return total, nil
}

var ErrUnallocatedPayments = errors.New("payments without product allocation")
var ErrInvalidPaymentItems = errors.New("invalid payment item selection")
var paymentQuantity = regexp.MustCompile(`^(0|[1-9][0-9]{0,7})(\.[0-9]{1,2})?$`)

// RemainingPaymentItems uses the complete history, before any shift visibility filter.
// A fully refunded charge releases its quantities; an amount-only payment cannot
// be retrospectively assigned to particular products.
func RemainingPaymentItems(items []PayableItem, payments []PaymentView) ([]PayableItem, error) {
	out := append([]PayableItem{}, items...)
	used := map[string]*big.Rat{}
	for _, p := range payments {
		net, ok := new(big.Rat).SetString(p.NetAmount)
		if !ok {
			return nil, ErrInvalidPaymentItems
		}
		if net.Sign() <= 0 {
			continue
		}
		if len(p.Items) == 0 {
			return nil, ErrUnallocatedPayments
		}
		for _, line := range p.Items {
			qty, ok := new(big.Rat).SetString(line.Qty)
			if !ok || qty.Sign() <= 0 {
				return nil, ErrInvalidPaymentItems
			}
			if used[line.OrderItemID] == nil {
				used[line.OrderItemID] = new(big.Rat)
			}
			used[line.OrderItemID].Add(used[line.OrderItemID], qty)
		}
	}
	for i := range out {
		qty, ok := new(big.Rat).SetString(out[i].Qty)
		if !ok {
			return nil, ErrInvalidPaymentItems
		}
		if consumed := used[out[i].OrderItemID]; consumed != nil {
			qty.Sub(qty, consumed)
		}
		if qty.Sign() < 0 {
			return nil, ErrInvalidPaymentItems
		}
		out[i].RemainingQty = qty.FloatString(2)
	}
	return out, nil
}

// SelectPaymentItems computes prices on the server. Incremental rounding ensures
// splitting fractional quantities never loses or creates a cent on a line.
func SelectPaymentItems(available []PayableItem, selected []PaymentItemInput, amount string) ([]PaymentItem, error) {
	if len(selected) == 0 || len(selected) > len(available) {
		return nil, ErrInvalidPaymentItems
	}
	byID := map[string]PayableItem{}
	for _, item := range available {
		byID[item.OrderItemID] = item
	}
	seen := map[string]bool{}
	out := make([]PaymentItem, 0, len(selected))
	total := new(big.Rat)
	for _, pick := range selected {
		item, ok := byID[pick.OrderItemID]
		if !ok || seen[pick.OrderItemID] || !paymentQuantity.MatchString(pick.Qty) {
			return nil, ErrInvalidPaymentItems
		}
		seen[pick.OrderItemID] = true
		qty, ok := new(big.Rat).SetString(pick.Qty)
		if !ok || qty.Sign() <= 0 {
			return nil, ErrInvalidPaymentItems
		}
		left, ok := new(big.Rat).SetString(item.RemainingQty)
		if !ok || qty.Cmp(left) > 0 {
			return nil, ErrInvalidPaymentItems
		}
		sold, ok := new(big.Rat).SetString(item.Qty)
		if !ok {
			return nil, ErrInvalidPaymentItems
		}
		price, ok := new(big.Rat).SetString(item.UnitPrice)
		if !ok || price.Sign() < 0 {
			return nil, ErrInvalidPaymentItems
		}
		before := new(big.Rat).Sub(sold, left)
		beforeValue, err := PaymentItemValue(item, before)
		if err != nil {
			return nil, err
		}
		afterValue, err := PaymentItemValue(item, new(big.Rat).Add(before, qty))
		if err != nil {
			return nil, err
		}
		lineTotal := new(big.Rat).Sub(afterValue, beforeValue)
		precision := 2
		if len(item.Segments) > 0 {
			price.Quo(lineTotal, qty)
			precision = 10
		}
		total.Add(total, lineTotal)
		out = append(out, PaymentItem{OrderItemID: pick.OrderItemID, Name: item.Name, Qty: qty.FloatString(2), UnitPrice: price.FloatString(precision), LineTotal: lineTotal.FloatString(2)})
	}
	paid, ok := new(big.Rat).SetString(amount)
	if !ok || total.Sign() <= 0 || total.Cmp(paid) != 0 {
		return nil, ErrInvalidPaymentItems
	}
	return out, nil
}
