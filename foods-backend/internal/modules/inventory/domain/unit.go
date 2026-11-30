package domain

import (
	"regexp"
	"strconv"
	"strings"
	"unicode/utf8"
)

type Unit struct {
	ID   string `json:"id"`
	Code string `json:"code"`
	Name string `json:"name"`
	// Countable indica que la unidad se cuenta por piezas (botella, lata...).
	Countable        bool   `json:"countable"`
	Family           string `json:"family"`
	FamilyLabel      string `json:"familyLabel"`
	ReferenceFactor  string `json:"referenceFactor"`
	InventoryDefault bool   `json:"inventoryDefault"`
	RecipeDefault    bool   `json:"recipeDefault"`
}

// PresentationRule es lo que la unidad base de un artículo permite al guardar
// una presentación.
type PresentationRule struct {
	Allowed   bool
	Countable bool
	UnitName  string
}

// PresentationContentError rechaza presentaciones de unidades contables con
// menos de una pieza; las unidades de medida admiten fracciones.
func PresentationContentError(rule PresentationRule, presentationType string, unitsPerPresentation float64) string {
	if !rule.Countable || presentationType == "unit" || unitsPerPresentation >= 1 {
		return ""
	}
	unit := strings.ToLower(strings.TrimSpace(rule.UnitName))
	if unit == "" {
		unit = "unidad"
	}
	return "La presentación debe contener al menos 1 " + unit + ". Las fracciones solo se usan con unidades de medida como kilos o litros."
}

type UnitInput struct {
	Code string `json:"code"`
	Name string `json:"name"`
}

var inventoryUnitCode = regexp.MustCompile(`^[a-z][a-z0-9_-]{0,31}$`)

func NormalizeUnit(in UnitInput) (UnitInput, string) {
	in.Code = strings.ToLower(strings.TrimSpace(in.Code))
	in.Name = strings.TrimSpace(in.Name)
	if !inventoryUnitCode.MatchString(in.Code) {
		return in, "El código debe tener hasta 32 caracteres: letras, números, guion o guion bajo."
	}
	if in.Name == "" || utf8.RuneCountInString(in.Name) > 80 {
		return in, "Ingresa un nombre de hasta 80 caracteres."
	}
	return in, ""
}

func ValidUnitCode(code string) bool { return inventoryUnitCode.MatchString(code) }

// NewUnitInput is what a user provides for a new unit: only its name. The
// code is internal and is derived from the name by the backend.
type NewUnitInput struct {
	Name string `json:"name"`
}

// NormalizeNewUnit trims and collapses spaces in the name and derives the base
// code. The repository makes the code unique and rejects repeated names.
func NormalizeNewUnit(in NewUnitInput) (UnitInput, string) {
	name := strings.Join(strings.Fields(in.Name), " ")
	if name == "" || utf8.RuneCountInString(name) > 80 {
		return UnitInput{Name: name}, "Ingresa un nombre de hasta 80 caracteres."
	}
	return UnitInput{Code: UnitCodeFromName(name), Name: name}, ""
}

var unitAccents = strings.NewReplacer("á", "a", "à", "a", "ä", "a", "â", "a", "é", "e", "è", "e", "ë", "e", "ê", "e", "í", "i", "ì", "i", "ï", "i", "î", "i", "ó", "o", "ò", "o", "ö", "o", "ô", "o", "ú", "u", "ù", "u", "ü", "u", "û", "u", "ñ", "n", "ç", "c")

// UnitNameKey compares unit names ignoring case, accents and repeated spaces,
// so «Atado», «atado» and «Átado» are the same unit.
func UnitNameKey(name string) string {
	return unitAccents.Replace(strings.ToLower(strings.Join(strings.Fields(name), " ")))
}

// UnitCodeFromName builds a valid internal code (^[a-z][a-z0-9_-]{0,31}$).
func UnitCodeFromName(name string) string {
	var b strings.Builder
	dash := false
	for _, r := range UnitNameKey(name) {
		if (r >= 'a' && r <= 'z') || (r >= '0' && r <= '9') {
			b.WriteRune(r)
			dash = false
		} else if !dash && b.Len() > 0 {
			b.WriteByte('-')
			dash = true
		}
	}
	code := strings.Trim(b.String(), "-")
	if code == "" || code[0] < 'a' || code[0] > 'z' {
		code = strings.TrimSuffix("u-"+code, "-")
	}
	return trimUnitCode(code, 32)
}

// UniqueUnitCode appends -2, -3… to base until the code is free.
func UniqueUnitCode(base string, taken func(string) bool) string {
	if !taken(base) {
		return base
	}
	for n := 2; ; n++ {
		suffix := "-" + strconv.Itoa(n)
		if code := trimUnitCode(base, 32-len(suffix)) + suffix; !taken(code) {
			return code
		}
	}
}

func trimUnitCode(code string, max int) string {
	if len(code) > max {
		code = code[:max]
	}
	return strings.TrimRight(code, "-_")
}
