package httpapi

import (
	"context"
	"fmt"
	"testing"
	"time"

	auditpg "github.com/foods-platform/foods-backend/internal/modules/audit/infrastructure/postgres"
	identityapp "github.com/foods-platform/foods-backend/internal/modules/identity/application"
	identitydomain "github.com/foods-platform/foods-backend/internal/modules/identity/domain"
	"github.com/foods-platform/foods-backend/internal/modules/identity/infrastructure/credentials"
	identitypg "github.com/foods-platform/foods-backend/internal/modules/identity/infrastructure/postgres"
	mailingapp "github.com/foods-platform/foods-backend/internal/modules/mailing/application"
	mailingpg "github.com/foods-platform/foods-backend/internal/modules/mailing/infrastructure/postgres"
	subscriptionapp "github.com/foods-platform/foods-backend/internal/modules/subscriptions/application"
	subscriptionpg "github.com/foods-platform/foods-backend/internal/modules/subscriptions/infrastructure/postgres"
	"github.com/foods-platform/foods-backend/internal/platform/database"
)

type availableTransport struct{}

func (availableTransport) Send(context.Context, string, string, string) error { return nil }
func (availableTransport) Describe() string                                   { return "test transport" }
func (availableTransport) Available() bool                                    { return true }

// El alta de un usuario confirma junto con su auditoría y su correo de
// bienvenida: si la auditoría falla, no queda usuario ni correo encolado.
func TestUserSaveCommitsAuditAndWelcomeTogether(t *testing.T) {
	api, s, roleID := seedUserCapacity(t, nil)
	pool := api.db
	ctx := context.Background()
	mailing := mailingapp.NewService(mailingpg.NewSettings(pool), mailingpg.NewMessages(pool), availableTransport{}, func() bool { return true }, nil, func() []string { return nil })
	admin := identityapp.NewAdministration(identitypg.NewAdministration(pool), database.NewUnitOfWork(pool), credentials.Credentials{},
		subscriptionapp.NewAccess(subscriptionpg.NewAccess(pool)), auditpg.New(pool)).WithMailing(mailing)
	nonce := time.Now().UnixNano()
	email := func(label string) string { return fmt.Sprintf("tx-%s-%d@example.test", label, nonce) }
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), `DELETE FROM mailing_messages WHERE recipient LIKE $1`, fmt.Sprintf("tx-%%-%d@example.test", nonce))
	})
	input := func(address string) identitydomain.UserInput {
		return identitydomain.UserInput{FullName: "Usuario Transaccional", Email: address, Password: "TxPass12345",
			Assignments: []identitydomain.UserAssignment{{RoleID: roleID, LocationID: s.LocationID}}}
	}
	count := func(query string, args ...any) int {
		t.Helper()
		var n int
		if err := pool.QueryRow(ctx, query, args...).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}

	id, err := admin.SaveUser(ctx, s, "", input(email("ok")))
	if err != nil {
		t.Fatal(err)
	}
	if n := count(`SELECT count(*) FROM audit_log WHERE organization_id=$1 AND action='user.created' AND entity_id=$2`, s.OrganizationID, id); n != 1 {
		t.Fatalf("audit rows: %d", n)
	}
	destination := count(`SELECT count(*) FROM locations l JOIN organization_fiscal_profiles p ON p.id=l.fiscal_profile_id AND p.active WHERE l.id=$1 AND l.active`, s.LocationID)
	if n := count(`SELECT count(*) FROM mailing_messages WHERE recipient=$1 AND type='signup'`, email("ok")); destination != 1 || n != 1 {
		t.Fatalf("welcome mail rows: %d (destination %d)", n, destination)
	}

	trigger := fmt.Sprintf("test_fail_audit_%d", nonce)
	if _, err = pool.Exec(ctx, fmt.Sprintf(`
		CREATE FUNCTION %[1]s() RETURNS trigger LANGUAGE plpgsql AS $$
		BEGIN IF NEW.organization_id='%[2]s'::uuid AND NEW.action='user.created' THEN RAISE EXCEPTION 'synthetic audit failure'; END IF; RETURN NEW; END $$;
		CREATE TRIGGER %[1]s BEFORE INSERT ON audit_log FOR EACH ROW EXECUTE FUNCTION %[1]s();`, trigger, s.OrganizationID)); err != nil {
		t.Fatal(err)
	}
	t.Cleanup(func() {
		_, _ = pool.Exec(context.Background(), fmt.Sprintf(`DROP TRIGGER IF EXISTS %[1]s ON audit_log; DROP FUNCTION IF EXISTS %[1]s();`, trigger))
	})
	if _, err = admin.SaveUser(ctx, s, "", input(email("fail"))); err == nil {
		t.Fatal("a failed audit must fail the save visibly")
	}
	if n := count(`SELECT count(*) FROM users WHERE email=$1`, email("fail")); n != 0 {
		t.Fatalf("user persisted without audit: %d", n)
	}
	if n := count(`SELECT count(*) FROM mailing_messages WHERE recipient=$1`, email("fail")); n != 0 {
		t.Fatalf("welcome mail persisted after rollback: %d", n)
	}
}
