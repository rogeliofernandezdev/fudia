package domain

import (
	"net/mail"
	"regexp"
	"strings"
)

type TenantOnboardingInput struct {
	FoundedOn        string              `json:"foundedOn"`
	TipSettings      *InitialTipSettings `json:"tipSettings,omitempty"`
	LegalName        string              `json:"legalName"`
	TradeName        string              `json:"tradeName"`
	TaxID            string              `json:"taxId"`
	Timezone         string              `json:"timezone"`
	Country          string              `json:"country"`
	Currency         string              `json:"currency"`
	CurrencyPosition string              `json:"currencyPosition"`
	TaxName          string              `json:"taxName"`
	TaxRate          string              `json:"taxRate"`
	TaxIncluded      bool                `json:"taxIncluded"`
	// SpecialTaxRegime enrolls the first fiscal profile in its country's
	// reduced IGV (Peru: MYPE restaurants in the SUNAT padrón); nil = general.
	SpecialTaxRegime    *string  `json:"specialTaxRegime"`
	LocationName        string   `json:"locationName"`
	LocationCode        string   `json:"locationCode"`
	DistrictCode        string   `json:"districtCode"`
	Address             string   `json:"address"`
	LocationPhone       string   `json:"locationPhone"`
	LocationOpenedOn    string   `json:"locationOpenedOn"`
	LocationHours       string   `json:"locationHours"`
	Latitude            *float64 `json:"latitude,omitempty"`
	Longitude           *float64 `json:"longitude,omitempty"`
	AdminName           string   `json:"adminName"`
	AdminEmail          string   `json:"adminEmail"`
	AdminPassword       string   `json:"adminPassword"`
	SendActivationEmail bool     `json:"sendActivationEmail"`
	PlanID              string   `json:"planId"`
	BillingCycle        string   `json:"billingCycle"`
	TermsAccepted       bool     `json:"termsAccepted"`
}

// Onboarding owns its input. Billing validates and persists it through its port.
type InitialTipSettings struct {
	Mode           string   `json:"mode"`
	Percentage     float64  `json:"percentage"`
	ShowSuggestion bool     `json:"showSuggestion"`
	AllowFixed     bool     `json:"allowFixed"`
	Channels       []string `json:"channels"`
}
type PlatformOrganizationPlan struct {
	ID   string `json:"id"`
	Code string `json:"code"`
	Name string `json:"name"`
}
type PlatformOrganizationSubscription struct {
	Plan         PlatformOrganizationPlan `json:"plan"`
	BillingCycle string                   `json:"billingCycle"`
	PriceAmount  string                   `json:"priceAmount"`
	Currency     string                   `json:"currency"`
	Status       string                   `json:"status"`
	RenewsAt     *string                  `json:"renewsAt"`
	TrialEndsAt  *string                  `json:"trialEndsAt"`
	AutoRenew    bool                     `json:"autoRenew"`
}
type PlatformOrganizationPayment struct {
	Amount   string  `json:"amount"`
	Currency string  `json:"currency"`
	PaidAt   *string `json:"paidAt"`
}
type PlatformOrganizationView struct {
	ID              string                            `json:"id"`
	LegalName       string                            `json:"legalName"`
	TradeName       string                            `json:"tradeName"`
	TaxID           string                            `json:"taxId"`
	Active          bool                              `json:"active"`
	CreatedAt       string                            `json:"createdAt"`
	Subscription    *PlatformOrganizationSubscription `json:"subscription"`
	LastPayment     *PlatformOrganizationPayment      `json:"lastPayment"`
	PaymentStanding string                            `json:"paymentStanding"`
	Tax             PlatformOrganizationTax           `json:"tax"`
}

// PlatformOrganizationTax is the tax of the company's default fiscal profile:
// its general rate and, when enrolled in a reduced IGV, the regime name and the
// rate it invoices with today (nil when no period covers today).
type PlatformOrganizationTax struct {
	Name          string  `json:"name"`
	Rate          string  `json:"rate"`
	SpecialRegime *string `json:"specialRegime"`
	SpecialRate   *string `json:"specialRate"`
}
type OptionView struct {
	Value string `json:"value"`
	Label string `json:"label"`
}
type PlatformOrganizationUsage struct {
	Locations    int  `json:"locations"`
	Users        int  `json:"users"`
	MaxLocations *int `json:"maxLocations"`
	MaxUsers     *int `json:"maxUsers"`
}
type PlatformOrganizationDetailSubscription struct {
	PlanName        string  `json:"planName"`
	BillingCycle    string  `json:"billingCycle"`
	PriceAmount     string  `json:"priceAmount"`
	Currency        string  `json:"currency"`
	Status          string  `json:"status"`
	StartedAt       string  `json:"startedAt"`
	RenewsAt        *string `json:"renewsAt"`
	TrialEndsAt     *string `json:"trialEndsAt"`
	AutoRenew       bool    `json:"autoRenew"`
	TermsVersion    *string `json:"termsVersion"`
	TermsAcceptedAt *string `json:"termsAcceptedAt"`
	ModuleCount     int     `json:"moduleCount"`
}
type PlatformOrganizationPayments struct {
	PaidCount  int     `json:"paidCount"`
	TotalPaid  string  `json:"totalPaid"`
	LastPaidAt *string `json:"lastPaidAt"`
}
type PlatformOrganizationAdmin struct {
	Name   string `json:"name"`
	Email  string `json:"email"`
	Active bool   `json:"active"`
}
type PlatformOrganizationLocation struct {
	ID      string `json:"id"`
	Name    string `json:"name"`
	Code    string `json:"code"`
	Address string `json:"address"`
	Phone   string `json:"phone"`
	Active  bool   `json:"active"`
}
type PlatformOrganizationDetail struct {
	ID              string                                  `json:"id"`
	LegalName       string                                  `json:"legalName"`
	TradeName       string                                  `json:"tradeName"`
	TaxID           string                                  `json:"taxId"`
	CountryCode     string                                  `json:"countryCode"`
	Currency        string                                  `json:"currency"`
	Timezone        string                                  `json:"timezone"`
	TaxName         string                                  `json:"taxName"`
	TaxRate         string                                  `json:"taxRate"`
	TaxIncluded     bool                                    `json:"taxIncluded"`
	Active          bool                                    `json:"active"`
	CreatedAt       string                                  `json:"createdAt"`
	PaymentStanding string                                  `json:"paymentStanding"`
	Usage           PlatformOrganizationUsage               `json:"usage"`
	Subscription    *PlatformOrganizationDetailSubscription `json:"subscription"`
	Payments        PlatformOrganizationPayments            `json:"payments"`
	Administrators  []PlatformOrganizationAdmin             `json:"administrators"`
	Locations       []PlatformOrganizationLocation          `json:"locations"`
}
type PlatformWhatsAppChannel struct {
	ID                  string `json:"id"`
	CountryCode         string `json:"countryCode"`
	CountryName         string `json:"countryName"`
	PhoneNumber         string `json:"phoneNumber"`
	DisplayName         string `json:"displayName"`
	Active              bool   `json:"active"`
	Provider            string `json:"provider"`
	ConnectionState     string `json:"connectionState"`
	Revision            int64  `json:"revision"`
	NeedsReconciliation bool   `json:"needsReconciliation"`
	ProviderKey         string `json:"-"`
	RoutingKey          string `json:"-"`
}
type PlatformWhatsAppChannelInput struct {
	CountryCode string `json:"countryCode"`
	PhoneNumber string `json:"phoneNumber"`
	DisplayName string `json:"displayName"`
	Active      bool   `json:"active"`
	Provider    string `json:"provider"`
	SessionRef  string `json:"sessionRef,omitempty"`
	Revision    *int64 `json:"revision,omitempty"`
	ProviderKey string `json:"-"`
}

var PaymentStandingOptions = []OptionView{
	{Value: "up_to_date", Label: "Al día"},
	{Value: "due_soon", Label: "Por vencer"},
	{Value: "overdue", Label: "Vencida"},
	{Value: "trial", Label: "En prueba"},
	{Value: "cancelled", Label: "Cancelada"},
	{Value: "none", Label: "Sin suscripción"},
}

const SubscriptionDueSoonDays = 7

var whatsappPhonePattern = regexp.MustCompile(`^\+?[0-9 ()-]+$`)

func NormalizeTenantOnboardingInput(in *TenantOnboardingInput) {
	in.LegalName = strings.TrimSpace(in.LegalName)
	in.TradeName = strings.TrimSpace(in.TradeName)
	in.TaxID = strings.TrimSpace(in.TaxID)
	in.Timezone = strings.TrimSpace(in.Timezone)
	in.Country = strings.ToUpper(strings.TrimSpace(in.Country))
	in.Currency = strings.ToUpper(strings.TrimSpace(in.Currency))
	in.CurrencyPosition = strings.TrimSpace(in.CurrencyPosition)
	in.TaxName = strings.TrimSpace(in.TaxName)
	in.LocationName = strings.TrimSpace(in.LocationName)
	in.LocationCode = strings.ToUpper(strings.TrimSpace(in.LocationCode))
	in.Address = strings.TrimSpace(in.Address)
	in.LocationPhone = strings.TrimSpace(in.LocationPhone)
	in.LocationHours = strings.TrimSpace(in.LocationHours)
	in.AdminName = strings.TrimSpace(in.AdminName)
	in.AdminEmail = strings.ToLower(strings.TrimSpace(in.AdminEmail))
	in.PlanID = strings.TrimSpace(in.PlanID)
	in.BillingCycle = strings.TrimSpace(in.BillingCycle)
}
func ValidOnboardingEmail(value string) bool {
	if value == "" || len(value) > 180 {
		return false
	}
	address, err := mail.ParseAddress(value)
	return err == nil && address.Address == value
}
func ValidOnboardingCoordinates(latitude, longitude *float64) bool {
	if (latitude == nil) != (longitude == nil) {
		return false
	}
	if latitude == nil {
		return true
	}
	return *latitude >= -90 && *latitude <= 90 && *longitude >= -180 && *longitude <= 180
}
func ValidPaymentStanding(value string) bool {
	for _, option := range PaymentStandingOptions {
		if option.Value == value {
			return true
		}
	}
	return false
}
func ValidatePlatformWhatsAppChannel(in *PlatformWhatsAppChannelInput) (string, string) {
	in.CountryCode = strings.ToUpper(strings.TrimSpace(in.CountryCode))
	in.PhoneNumber = strings.TrimSpace(in.PhoneNumber)
	in.DisplayName = strings.TrimSpace(in.DisplayName)
	in.Provider = strings.ToUpper(strings.TrimSpace(in.Provider))
	if in.Provider == "" {
		in.Provider = MetaCloudAPI
	}
	if in.Provider != MetaCloudAPI && in.Provider != Whatsmeow && in.Provider != FudiaWeb {
		return "invalid_provider", "Selecciona un proveedor de WhatsApp válido."
	}
	if len(in.CountryCode) != 2 {
		return "invalid_country", "Selecciona un país válido."
	}
	if in.Provider == FudiaWeb {
		in.PhoneNumber = ""
	} else {
		phone := WhatsAppDigits(in.PhoneNumber)
		if !whatsappPhonePattern.MatchString(in.PhoneNumber) || len(phone) < 8 || len(phone) > 15 || phone[0] == '0' || len(in.PhoneNumber) > 40 {
			return "invalid_phone", "Ingresa un número de WhatsApp válido."
		}
		in.PhoneNumber = "+" + phone
	}
	if in.DisplayName == "" || len(in.DisplayName) > 120 {
		return "invalid_name", "Ingresa un nombre de hasta 120 caracteres."
	}
	return "", ""
}
