package database

import (
	"testing"
	"time"
)

func TestTimeoutsFromEnvOverridesAndDisables(t *testing.T) {
	env := map[string]string{"DATABASE_STATEMENT_TIMEOUT": "2m", "DATABASE_LOCK_TIMEOUT": "0"}
	got, err := TimeoutsFromEnv(APISessionTimeouts, func(k string) string { return env[k] })
	if err != nil {
		t.Fatal(err)
	}
	if got.Statement != 2*time.Minute || got.Lock != 0 || got.IdleInTransaction != APISessionTimeouts.IdleInTransaction {
		t.Fatalf("unexpected timeouts: %+v", got)
	}
	if _, err := TimeoutsFromEnv(APISessionTimeouts, func(k string) string {
		if k == "DATABASE_IDLE_IN_TRANSACTION_TIMEOUT" {
			return "soon"
		}
		return ""
	}); err == nil {
		t.Fatal("invalid duration accepted")
	}
}

func TestApplySessionTimeoutsKeepsURLParameters(t *testing.T) {
	params := map[string]string{"lock_timeout": "500"}
	ApplySessionTimeouts(params, APISessionTimeouts)
	if params["statement_timeout"] != "30000" || params["lock_timeout"] != "500" || params["idle_in_transaction_session_timeout"] != "60000" {
		t.Fatalf("unexpected runtime params: %v", params)
	}
	maintenance := map[string]string{}
	ApplySessionTimeouts(maintenance, MaintenanceSessionTimeouts)
	if maintenance["statement_timeout"] != "0" || maintenance["lock_timeout"] != "0" {
		t.Fatalf("maintenance must stay unbounded: %v", maintenance)
	}
	if StatementTimeoutSQL(90*time.Second) != "SET LOCAL statement_timeout = 90000" {
		t.Fatal("unexpected SET LOCAL")
	}
}
