package main

import (
	"encoding/pem"
	"github.com/jackc/pgx/v5"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"testing"
)

func TestDatabaseGuardPreservesTLSAndOverridesEveryDatabaseSelector(t *testing.T) {
	server := httptest.NewTLSServer(nil)
	defer server.Close()
	certificate := filepath.Join(t.TempDir(), "ca.pem")
	if err := os.WriteFile(certificate, pem.EncodeToMemory(&pem.Block{Type: "CERTIFICATE", Bytes: server.Certificate().Raw}), 0600); err != nil {
		t.Fatal(err)
	}
	raw := "postgres://synthetic:private@10.60.1.2/original?sslmode=verify-full&sslrootcert=" + url.QueryEscape(certificate) + "&dbname=original"
	result, err := databaseURL(raw, acceptanceDatabase)
	if err != nil {
		t.Fatal(err)
	}
	cfg, err := pgx.ParseConfig(result)
	if err != nil {
		t.Fatal("invalid rewritten URI")
	}
	if cfg.Database != acceptanceDatabase || cfg.Host != "10.60.1.2" {
		t.Fatal("incorrect isolated target")
	}
	u, _ := url.Parse(result)
	if u.Query().Get("sslmode") != "verify-full" || u.Query().Get("sslrootcert") != certificate {
		t.Fatal("TLS was weakened")
	}
	for _, target := range []string{"", "postgres", "foods_realtime_test"} {
		if _, err := databaseURL(raw, target); err == nil {
			t.Fatal("accepted non-authorized database")
		}
	}
}
