package postgres

import (
	"strings"
	"testing"
)

func TestContainsPatternMatchesWildcardsLiterally(t *testing.T) {
	cases := map[string]string{
		" arroz ":   "%arroz%",
		"50%":       `%50\%%`,
		"agua_mesa": `%agua\_mesa%`,
		`a\b`:       `%a\\b%`,
		"":          "%%",
	}
	for query, want := range cases {
		if got := containsPattern(query); got != want {
			t.Fatalf("containsPattern(%q)=%q, want %q", query, got, want)
		}
	}
}

func TestItemStatusFilterSupportsOutAndLowStock(t *testing.T) {
	sql := itemStatusFilter("$6")
	for _, want := range []string{
		"$6='out'",
		"COALESCE(sb.quantity,0)<=0",
		"$6='low'",
		"COALESCE(sb.quantity,0)>0",
		"COALESCE(ils.minimum_stock,ii.minimum_stock)>0",
		"COALESCE(sb.quantity,0)<=COALESCE(ils.minimum_stock,ii.minimum_stock)",
		"$6 NOT IN ('all','inactive','out','low')",
	} {
		if !strings.Contains(sql, want) {
			t.Fatalf("itemStatusFilter missing %q in %s", want, sql)
		}
	}
}
