package main

import (
	"testing"

	"github.com/jackc/pgx/v5/pgxpool"
)

func TestValidateTargetRequiresRestoreNameAndExplicitRemoteOptIn(t *testing.T) {
	cases := []struct {
		url         string
		allowRemote bool
		ok          bool
	}{
		{"postgres://u:p@localhost:5432/foods_restore_20261129?sslmode=disable", false, true},
		{"postgres://u:p@localhost:5432/foods?sslmode=disable", false, false},
		{"postgres://u:p@10.1.2.3:5432/foods_restore_x?sslmode=require", false, false},
		{"postgres://u:p@10.1.2.3:5432/foods_restore_x?sslmode=require", true, true},
		{"postgres://u:p@10.1.2.3:5432/foods_restore_x?sslmode=disable", true, false},
		{"postgres://u:p@10.1.2.3:5432/foods_prod?sslmode=require", true, false},
		{"host=/cloudsql/p:r:clone user=u dbname=foods_restore_x sslmode=disable", true, true},
		{"host=/cloudsql/p:r:clone user=u dbname=foods_restore_x sslmode=disable", false, false},
	}
	for _, c := range cases {
		cfg, err := pgxpool.ParseConfig(c.url)
		if err != nil {
			t.Fatalf("%s: %v", c.url, err)
		}
		if err := validateTarget(cfg, c.allowRemote); (err == nil) != c.ok {
			t.Errorf("%s allowRemote=%v: got err=%v, want ok=%v", c.url, c.allowRemote, err, c.ok)
		}
	}
}
