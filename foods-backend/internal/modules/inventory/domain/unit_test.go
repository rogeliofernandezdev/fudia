package domain

import (
	"strings"
	"testing"
)

func TestNormalizeNewUnitDerivesInternalCode(t *testing.T) {
	for name, code := range map[string]string{
		"Atado":                                "atado",
		"  Saco   de 25 kg ":                   "saco-de-25-kg",
		"Ración pequeña":                       "racion-pequena",
		"25 kg":                                "u-25-kg",
		"½":                                    "u",
		"Bolsa / caja (grande)!":               "bolsa-caja-grande",
		strings.Repeat("Paquete familiar ", 4): "paquete-familiar-paquete-familia",
	} {
		in, invalid := NormalizeNewUnit(NewUnitInput{Name: name})
		if invalid != "" || in.Code != code || !ValidUnitCode(in.Code) {
			t.Fatalf("%q → %q (%s)", name, in.Code, invalid)
		}
	}
	if _, invalid := NormalizeNewUnit(NewUnitInput{Name: "   "}); invalid == "" {
		t.Fatal("empty name accepted")
	}
	if _, invalid := NormalizeNewUnit(NewUnitInput{Name: strings.Repeat("a", 81)}); invalid == "" {
		t.Fatal("long name accepted")
	}
}

func TestUnitNameKeyIgnoresCaseAccentsAndSpaces(t *testing.T) {
	if UnitNameKey(" Átado  grande") != UnitNameKey("atado grande") {
		t.Fatal("equal names differ")
	}
	if UnitNameKey("Atado") == UnitNameKey("Atados") {
		t.Fatal("different names match")
	}
}

func TestUniqueUnitCodeAddsSuffixWithinLimit(t *testing.T) {
	taken := map[string]bool{"atado": true, "atado-2": true}
	if code := UniqueUnitCode("atado", func(c string) bool { return taken[c] }); code != "atado-3" {
		t.Fatalf("suffix: %s", code)
	}
	long := strings.Repeat("a", 32)
	code := UniqueUnitCode(long, func(c string) bool { return c == long })
	if code != strings.Repeat("a", 30)+"-2" || !ValidUnitCode(code) {
		t.Fatalf("long suffix: %s", code)
	}
}
