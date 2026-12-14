package domain

import (
	"errors"
	"net/mail"
	"regexp"
	"strings"
	"unicode/utf8"
)

type Document struct {
	Country    string `json:"country"`
	Type       string `json:"documentType"`
	Number     string `json:"documentNumber"`
	Normalized string `json:"-"`
}

type CompanyInput struct {
	Document
	Name      string    `json:"name"`
	TradeName string    `json:"tradeName"`
	Email     string    `json:"email"`
	Phone     string    `json:"phone"`
	TypeIDs   *[]string `json:"typeIds"`
	Version   string    `json:"version"`
	// Deprecated: accepted for older clients; registration needs no manual confirmation.
	ConfirmWithoutDocument bool `json:"confirmWithoutDocument"`
}

type Classification struct {
	ID           string `json:"id"`
	Name         string `json:"name"`
	Description  string `json:"description"`
	Active       bool   `json:"active"`
	System       bool   `json:"system"`
	Version      string `json:"version"`
	CompanyCount int    `json:"companyCount"`
}

type ClassificationInput struct {
	Name        string `json:"name"`
	Description string `json:"description"`
	Active      bool   `json:"active"`
	Version     string `json:"version"`
}

type Company struct {
	ID string `json:"id"`
	Document
	Name           string           `json:"name"`
	TradeName      string           `json:"tradeName"`
	Email          string           `json:"email,omitempty"`
	Phone          string           `json:"phone,omitempty"`
	Active         bool             `json:"active"`
	Version        string           `json:"version"`
	Types          []Classification `json:"types"`
	SupplierStatus string           `json:"supplierStatus,omitempty"`
	SupplierID     string           `json:"supplierId,omitempty"`
	DeliveryStatus string           `json:"deliveryStatus,omitempty"`
	NeedsReview    bool             `json:"needsReview,omitempty"`
}

type Country struct {
	Code         string `json:"code"`
	Name         string `json:"name"`
	DocumentType string `json:"documentType"`
}

type Page struct {
	Items          []Company        `json:"items"`
	Types          []Classification `json:"types"`
	Countries      []Country        `json:"countries"`
	DefaultCountry string           `json:"defaultCountry"`
	Total          int              `json:"total"`
}

type Filter struct {
	Query, Status, ID                             string
	Types                                         []string
	Page, Size                                    int
	Document                                      *Document
	DocumentPrefix                                bool
	IncludeOptions, Contacts, Suppliers, Delivery bool
}

type StatusInput struct {
	Active  bool   `json:"active"`
	Version string `json:"version"`
}

var (
	peruvianTaxID = regexp.MustCompile(`^[0-9]{11}$`)
	rucPrefix     = regexp.MustCompile(`^[0-9]{4,10}$`)
	otherTaxID    = regexp.MustCompile(`^[A-Z0-9][A-Z0-9. /-]{0,38}[A-Z0-9]$`)
	countryCode   = regexp.MustCompile(`^[A-Z]{2}$`)
	identifier    = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
)

func ValidID(value string) bool { return identifier.MatchString(value) }

func FiscalDocumentType(country string) string {
	if country == "PE" {
		return "RUC"
	}
	return "TAX_ID"
}

func NormalizeRUCPrefix(doc Document) (Document, error) {
	doc.Normalized = strings.NewReplacer(" ", "", "-", "").Replace(doc.Number)
	if doc.Type != "RUC" || !rucPrefix.MatchString(doc.Normalized) {
		return doc, invalid("Ingresa entre 4 y 10 dígitos para buscar por el inicio del RUC.")
	}
	return doc, nil
}

func NormalizeDocument(doc Document) (Document, error) {
	doc.Country = strings.ToUpper(strings.TrimSpace(doc.Country))
	doc.Type = strings.ToUpper(strings.TrimSpace(doc.Type))
	doc.Number = strings.TrimSpace(doc.Number)
	if doc.Country != "" && !countryCode.MatchString(doc.Country) {
		return doc, invalid("Selecciona un país fiscal válido.")
	}
	if doc.Number == "" {
		doc.Type = ""
		return doc, nil
	}
	if doc.Country == "PE" && doc.Type == "RUC" {
		doc.Normalized = strings.NewReplacer(" ", "", "-", "").Replace(doc.Number)
		if !peruvianTaxID.MatchString(doc.Normalized) {
			return doc, invalid("Ingresa un RUC de 11 dígitos.")
		}
		doc.Number = doc.Normalized
		return doc, nil
	}
	if doc.Country == "" || doc.Country == "PE" || doc.Type != "TAX_ID" || !otherTaxID.MatchString(strings.ToUpper(doc.Number)) {
		return doc, invalid("Revisa el país, el tipo y el formato del documento fiscal.")
	}
	// Separators and leading zeros may be significant outside Peru.
	doc.Normalized = strings.ToUpper(doc.Number)
	return doc, nil
}

func NormalizeCompany(in CompanyInput) (CompanyInput, error) {
	in.Name = strings.TrimSpace(in.Name)
	in.TradeName = strings.TrimSpace(in.TradeName)
	in.Email = strings.TrimSpace(in.Email)
	in.Phone = strings.TrimSpace(in.Phone)
	if in.Name == "" || utf8.RuneCountInString(in.Name) > 180 || utf8.RuneCountInString(in.TradeName) > 180 || len(in.Email) > 180 || utf8.RuneCountInString(in.Phone) > 40 {
		return in, invalid("Ingresa la razón social y revisa la longitud de los datos generales.")
	}
	if in.Email != "" {
		address, err := mail.ParseAddress(in.Email)
		if err != nil || address.Address != in.Email {
			return in, invalid("Ingresa un correo válido.")
		}
	}
	if in.TypeIDs != nil {
		if len(*in.TypeIDs) > 50 {
			return in, invalid("Selecciona hasta 50 clasificaciones.")
		}
		seen := make(map[string]bool, len(*in.TypeIDs))
		for _, id := range *in.TypeIDs {
			key := strings.ToLower(id)
			if !ValidID(id) || seen[key] {
				return in, invalid("Selecciona clasificaciones válidas sin repetirlas.")
			}
			seen[key] = true
		}
	}
	var err error
	in.Document, err = NormalizeDocument(in.Document)
	return in, err
}

func NormalizeClassification(in ClassificationInput) (ClassificationInput, error) {
	in.Name = strings.Join(strings.Fields(in.Name), " ")
	in.Description = strings.TrimSpace(in.Description)
	if in.Name == "" || utf8.RuneCountInString(in.Name) > 80 || utf8.RuneCountInString(in.Description) > 500 {
		return in, invalid("Ingresa un nombre de hasta 80 caracteres y una descripción de hasta 500 caracteres.")
	}
	return in, nil
}

func invalid(message string) error {
	return errors.New(message)
}
