package httpapi

import (
	"context"
	"os"
	"path/filepath"
	"testing"
)

func TestImpulsoPlanLimitsMigration(t *testing.T) {
	pool := integrationPool(t)
	ctx := context.Background()
	migration := func(direction string) string {
		t.Helper()
		data, err := os.ReadFile(filepath.Join("..", "..", "..", "migrations", "000204_impulso_plan_limits."+direction+".sql"))
		if err != nil {
			t.Fatal(err)
		}
		return string(data)
	}
	tx, err := pool.Begin(ctx)
	if err != nil {
		t.Fatal(err)
	}
	defer tx.Rollback(ctx)
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := tx.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	type planLimits struct {
		trialDays    int
		maxLocations *int
		maxUsers     *int
	}
	readPlan := func(code string) planLimits {
		t.Helper()
		var out planLimits
		if err := tx.QueryRow(ctx, `SELECT trial_days,max_locations,max_users FROM subscription_plans WHERE code=$1`, code).Scan(&out.trialDays, &out.maxLocations, &out.maxUsers); err != nil {
			t.Fatal(err)
		}
		return out
	}

	// Simulate pre-migration state where Impulso still has 14 days, 3 locations, and 20 users.
	exec(migration("down"))
	exec(`UPDATE subscription_plans SET trial_days=14,max_locations=3,max_users=20 WHERE code='impulso'`)
	emprendeBefore := readPlan("emprende")
	escalaBefore := readPlan("escala")

	exec(migration("up"))
	impulso := readPlan("impulso")
	if impulso.trialDays != 1 || impulso.maxLocations == nil || *impulso.maxLocations != 2 || impulso.maxUsers == nil || *impulso.maxUsers != 12 {
		t.Fatalf("impulso after up = %+v, want trial=1 locations=2 users=12", impulso)
	}
	if got := readPlan("emprende"); got.trialDays != emprendeBefore.trialDays || *got.maxLocations != *emprendeBefore.maxLocations || *got.maxUsers != *emprendeBefore.maxUsers {
		t.Fatalf("emprende changed unexpectedly: got %+v want %+v", got, emprendeBefore)
	}
	if got := readPlan("escala"); got.trialDays != escalaBefore.trialDays || *got.maxLocations != *escalaBefore.maxLocations || *got.maxUsers != *escalaBefore.maxUsers {
		t.Fatalf("escala changed unexpectedly: got %+v want %+v", got, escalaBefore)
	}

	// Rollback restores previous Impulso values when unmodified afterwards.
	exec(migration("down"))
	restored := readPlan("impulso")
	if restored.trialDays != 14 || restored.maxLocations == nil || *restored.maxLocations != 3 || restored.maxUsers == nil || *restored.maxUsers != 20 {
		t.Fatalf("impulso after down = %+v, want trial=14 locations=3 users=20", restored)
	}

	// Rollback preserves administrative edits made after the migration.
	exec(migration("up"))
	exec(`UPDATE subscription_plans SET trial_days=7,max_locations=4,max_users=25,updated_at=clock_timestamp()+interval '1 second' WHERE code='impulso'`)
	exec(migration("down"))
	edited := readPlan("impulso")
	if edited.trialDays != 7 || edited.maxLocations == nil || *edited.maxLocations != 4 || edited.maxUsers == nil || *edited.maxUsers != 25 {
		t.Fatalf("down overwrote later admin edit: %+v", edited)
	}
}
