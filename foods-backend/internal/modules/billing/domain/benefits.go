package domain

import (
	"errors"
	"math/big"
	"strings"
)

var ErrInvalidBenefit = errors.New("invalid benefit selection")

type BenefitGroup struct {
	ID          string `json:"id"`
	Name        string `json:"name"`
	Description string `json:"description"`
	Percentage  string `json:"percentage"`
	Active      bool   `json:"active"`
	Version     string `json:"version"`
}
type BenefitGroupInput struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Percentage  string `json:"percentage"`
	Active      bool   `json:"active"`
	Version     string `json:"version"`
}
type BenefitMember struct {
	GroupVersion string `json:"groupVersion"`
	ID           string `json:"id"`
	Kind         string `json:"kind"`
	SubjectID    string `json:"subjectId"`
	Name         string `json:"name"`
	Document     string `json:"document"`
	GroupID      string `json:"groupId"`
	GroupName    string `json:"groupName"`
	Percentage   string `json:"percentage"`
	Active       bool   `json:"active"`
}
type BenefitMemberInput struct {
	Kind      string `json:"kind"`
	SubjectID string `json:"subjectId"`
	GroupID   string `json:"groupId"`
	Active    bool   `json:"active"`
}
type BenefitReason struct {
	ID   string `json:"id"`
	Name string `json:"name"`
}
type SupervisorCredentials struct {
	Email    string `json:"email"`
	Password string `json:"password,omitempty"`
}
type BenefitInput struct {
	ExpectedTotal      string                 `json:"expectedTotal,omitempty"`
	GroupVersion       string                 `json:"groupVersion,omitempty"`
	ShiftID            string                 `json:"shiftId,omitempty"`
	Kind               string                 `json:"kind"`
	MemberID           string                 `json:"memberId"`
	Version            string                 `json:"version"`
	All                bool                   `json:"all"`
	Items              []PaymentItemInput     `json:"items"`
	ReasonID           string                 `json:"reasonId"`
	Notes              string                 `json:"notes"`
	CredentialVerified bool                   `json:"credentialVerified"`
	Supervisor         *SupervisorCredentials `json:"supervisor,omitempty"`
}
type BenefitLine struct {
	OrderItemID string  `json:"orderItemId"`
	Name        string  `json:"name"`
	Qty         string  `json:"qty"`
	UnitPrice   string  `json:"unitPrice"`
	Amount      string  `json:"amount"`
	Cost        *string `json:"cost"`
}
type ExternalBeneficiary struct {
	ID        string `json:"id"`
	Name      string `json:"name"`
	TaxID     string `json:"taxId"`
	Email     string `json:"email"`
	Phone     string `json:"phone"`
	Active    bool   `json:"active"`
	GroupID   string `json:"groupId"`
	GroupName string `json:"groupName"`
}
type AppliedBenefit struct {
	ID                 string        `json:"id"`
	Kind               string        `json:"kind"`
	GroupName          string        `json:"groupName"`
	BeneficiaryName    string        `json:"beneficiaryName"`
	Percentage         string        `json:"percentage"`
	Amount             string        `json:"amount"`
	Reason             string        `json:"reason"`
	Notes              string        `json:"notes"`
	CredentialVerified bool          `json:"credentialVerified"`
	CreatedBy          string        `json:"createdBy"`
	AuthorizedBy       string        `json:"authorizedBy"`
	CreatedAt          string        `json:"createdAt"`
	Voided             bool          `json:"voided"`
	VoidedBy           string        `json:"voidedBy"`
	VoidedAt           string        `json:"voidedAt"`
	VoidReason         string        `json:"voidReason"`
	Lines              []BenefitLine `json:"lines"`
}
type BenefitSourceLine struct {
	ID, Name, Qty, UnitPrice, UsedQty string
	TotalCost                         *string
}
type BenefitCalculation struct {
	Lines  []BenefitLine `json:"lines"`
	Amount string        `json:"amount"`
}

// Exact decimal input, positive quantities and half-away-from-zero cents. The
// cumulative gross base preserves cents when fractional units split a line.
func CalculateBenefit(source []BenefitSourceLine, in BenefitInput, percentage string) (BenefitCalculation, error) {
	out := BenefitCalculation{Lines: []BenefitLine{}}
	if in.Kind != "discount" && in.Kind != "courtesy" {
		return out, ErrInvalidBenefit
	}
	if in.All && len(in.Items) > 0 || !in.All && len(in.Items) == 0 {
		return out, ErrInvalidBenefit
	}
	rate, ok := new(big.Rat).SetString(percentage)
	if !ok || rate.Sign() < 0 || rate.Cmp(big.NewRat(100, 1)) > 0 {
		return out, ErrInvalidBenefit
	}
	if in.Kind == "courtesy" {
		rate = big.NewRat(100, 1)
	}
	rate.Quo(rate, big.NewRat(100, 1))
	picks := map[string]string{}
	for _, p := range in.Items {
		if _, exists := picks[p.OrderItemID]; exists || !paymentQuantity.MatchString(p.Qty) {
			return out, ErrInvalidBenefit
		}
		picks[p.OrderItemID] = p.Qty
	}
	total := new(big.Rat)
	for _, line := range source {
		raw, selected := picks[line.ID]
		if !in.All && !selected {
			continue
		}
		sold, ok := new(big.Rat).SetString(line.Qty)
		if !ok || sold.Sign() <= 0 {
			return out, ErrInvalidBenefit
		}
		used := new(big.Rat)
		if line.UsedQty != "" {
			var ok bool
			used, ok = new(big.Rat).SetString(line.UsedQty)
			if !ok || used.Sign() < 0 {
				return out, ErrInvalidBenefit
			}
		}
		available := new(big.Rat).Sub(sold, used)
		if in.All {
			raw = available.FloatString(2)
			if available.Sign() == 0 {
				continue
			}
		}
		qty, ok := new(big.Rat).SetString(raw)
		if !ok || qty.Sign() <= 0 || qty.Cmp(available) > 0 {
			return out, ErrInvalidBenefit
		}
		price, ok := new(big.Rat).SetString(line.UnitPrice)
		if !ok || price.Sign() < 0 {
			return out, ErrInvalidBenefit
		}
		before, _ := new(big.Rat).SetString(new(big.Rat).Mul(used, price).FloatString(2))
		after, _ := new(big.Rat).SetString(new(big.Rat).Mul(new(big.Rat).Add(used, qty), price).FloatString(2))
		amount, _ := new(big.Rat).SetString(new(big.Rat).Mul(new(big.Rat).Sub(after, before), rate).FloatString(2))
		var cost *string
		if line.TotalCost != nil {
			value, ok := new(big.Rat).SetString(*line.TotalCost)
			if !ok || value.Sign() < 0 {
				return out, ErrInvalidBenefit
			}
			snapshot := new(big.Rat).Quo(new(big.Rat).Mul(value, qty), sold).FloatString(6)
			cost = &snapshot
		}
		out.Lines = append(out.Lines, BenefitLine{OrderItemID: line.ID, Name: line.Name, Qty: qty.FloatString(2), UnitPrice: price.FloatString(2), Amount: amount.FloatString(2), Cost: cost})
		total.Add(total, amount)
		delete(picks, line.ID)
	}
	if len(picks) > 0 || len(out.Lines) == 0 {
		return out, ErrInvalidBenefit
	}
	out.Amount = total.FloatString(2)
	return out, nil
}

func NormalizeBenefitGroup(in BenefitGroupInput) (BenefitGroupInput, error) {
	in.Name = strings.TrimSpace(in.Name)
	in.Description = strings.TrimSpace(in.Description)
	p, ok := new(big.Rat).SetString(in.Percentage)
	if in.Name == "" || len(in.Name) > 180 || len(in.Description) > 500 || !paymentQuantity.MatchString(in.Percentage) || !ok || p.Sign() < 0 || p.Cmp(big.NewRat(100, 1)) > 0 {
		return in, ErrInvalidBenefit
	}
	in.Percentage = p.FloatString(2)
	return in, nil
}
