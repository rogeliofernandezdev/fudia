package domain

import (
	"fmt"
	"regexp"
	"strings"
)

type PaymentMethodView struct {
	Code            string `json:"code"`
	Name            string `json:"name"`
	Description     string `json:"description"`
	Active          bool   `json:"active"`
	SalesEnabled    bool   `json:"salesEnabled"`
	ExpensesEnabled bool   `json:"expensesEnabled"`
	AffectsCash     bool   `json:"affectsCash"`
	SortOrder       int    `json:"sortOrder"`
}
type PaymentMethodInput struct {
	Code            string `json:"code,omitempty"`
	Name            string `json:"name"`
	Description     string `json:"description"`
	SalesEnabled    bool   `json:"salesEnabled"`
	ExpensesEnabled bool   `json:"expensesEnabled"`
	AffectsCash     bool   `json:"affectsCash"`
	SortOrder       *int   `json:"sortOrder,omitempty"`
}

var PaymentMethodCodePattern = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]{0,39}$`)

var reservedPaymentMethodCodes = map[string]bool{
	"order":       true,
	"operational": true,
	// Medio del sistema: no pertenece al catálogo de la empresa.
	PlatformPaymentMethod: true,
}

// ExternalOrderTerms son las condiciones de cobro de un pedido según su origen.
type ExternalOrderTerms struct {
	// External: llegó de una plataforma de delivery; se cobra completo, no en partes.
	External bool
	// PlatformPaid: además, el cliente ya lo pagó en la app.
	PlatformPaid bool
}

// PlatformPaymentMethod registra lo que el cliente ya pagó en la app de una
// plataforma de delivery. No mueve efectivo: la plataforma lo liquida después.
const (
	PlatformPaymentMethod     = "delivery_platform"
	PlatformPaymentMethodName = "Pagado en plataforma"
)

// Inactive entries retain their history and still consume a catalog slot.
const MaxPaymentMethods = 4

// Retained for activation checks on catalogs created before the total limit.
const MaxActivePaymentMethods = MaxPaymentMethods

const PaymentMethodOrderStep = 10

func NormalizePaymentMethodInput(in *PaymentMethodInput) {
	in.Code = strings.ToLower(strings.TrimSpace(in.Code))
	in.Name = strings.TrimSpace(in.Name)
	in.Description = strings.TrimSpace(in.Description)
}
func ValidPaymentMethodInput(in PaymentMethodInput, creating bool) bool {
	if creating && in.Code != "" && (!PaymentMethodCodePattern.MatchString(in.Code) || reservedPaymentMethodCodes[in.Code]) {
		return false
	}
	if in.Name == "" || len(in.Name) > 80 || len(in.Description) > 180 {
		return false
	}
	if in.SortOrder != nil && (*in.SortOrder < 0 || *in.SortOrder > 9999) {
		return false
	}
	return in.SalesEnabled || in.ExpensesEnabled
}

// GeneratePaymentMethodCode builds a clean, unique slug from the user-facing name.
func GeneratePaymentMethodCode(name string, existing map[string]bool) string {
	base := slugifyPaymentMethodName(name)
	if base == "" || reservedPaymentMethodCodes[base] {
		base = "medio"
	}
	if !existing[base] {
		return base
	}
	prefix := base
	if len(prefix) > 35 {
		prefix = strings.TrimRight(prefix[:35], "_-")
		if prefix == "" {
			prefix = "medio"
		}
	}
	for n := 2; n < 1000; n++ {
		candidate := fmt.Sprintf("%s_%d", prefix, n)
		if !existing[candidate] {
			return candidate
		}
	}
	return prefix + "_x"
}

func slugifyPaymentMethodName(name string) string {
	var b strings.Builder
	prevSep := true
	for _, r := range strings.ToLower(strings.TrimSpace(name)) {
		switch r {
		case 'á', 'à', 'ä', 'â':
			r = 'a'
		case 'é', 'è', 'ë', 'ê':
			r = 'e'
		case 'í', 'ì', 'ï', 'î':
			r = 'i'
		case 'ó', 'ò', 'ö', 'ô':
			r = 'o'
		case 'ú', 'ù', 'ü', 'û':
			r = 'u'
		case 'ñ':
			r = 'n'
		case 'ç':
			r = 'c'
		}
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			prevSep = false
		} else if !prevSep {
			b.WriteByte('_')
			prevSep = true
		}
		if b.Len() >= 36 {
			break
		}
	}
	return strings.Trim(b.String(), "_-")
}
