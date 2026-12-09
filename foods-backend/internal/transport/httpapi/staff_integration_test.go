package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"net/http/httptest"
	"testing"
	"time"

	identity "github.com/foods-platform/foods-backend/internal/modules/identity/domain"
)

func TestUnifiedStaffEndpoints(t *testing.T) {
	limit := 2
	api, s, role := seedUserCapacity(t, &limit)
	ctx := context.Background()
	pool := api.db
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`UPDATE roles SET system_key='administrator',permissions=$2,menu_access=$3 WHERE id=$1`, role, identity.CompanyAdministratorPermissions, identity.CompanyAdministratorMenuAccess)
	exec(`INSERT INTO organization_modules(organization_id,module_key,active) VALUES($1,'personal',true) ON CONFLICT(organization_id,module_key) DO UPDATE SET active=true`, s.OrganizationID)
	exec(`UPDATE locations SET timezone='America/Lima' WHERE id=$1`, s.LocationID)

	var waiterRole string
	if err := pool.QueryRow(ctx, `INSERT INTO roles(organization_id,name,permissions,menu_access) VALUES($1,'Mozo',ARRAY['orders.read','attendance.self'],ARRAY['pedidos','personal']) RETURNING id::text`, s.OrganizationID).Scan(&waiterRole); err != nil {
		t.Fatal(err)
	}

	admin := companySession(t, api, s)
	expect := func(rec *httptest.ResponseRecorder, status int) {
		t.Helper()
		if rec.Code != status {
			t.Fatalf("status %d expected %d: %s", rec.Code, status, rec.Body.String())
		}
	}

	zone, _ := time.LoadLocation("America/Lima")
	today := time.Now().In(zone).Format("2006-01-02")
	suffix := time.Now().UnixNano()

	// 1. Atomic creation: user + employment in a single POST /v1/admin/staff.
	email1 := fmt.Sprintf("mozo-%d@example.test", suffix)
	rec := admin("POST", "/v1/admin/staff", identity.StaffInput{
		FullName: "Luis Paredes",
		Access: &identity.StaffAccessInput{
			Email:       email1,
			Password:    "ClaveSegura123",
			Assignments: []identity.UserAssignment{{RoleID: waiterRole, LocationID: s.LocationID}},
		},
		Employment: &identity.StaffEmploymentInput{
			Document:      "DNI-1001",
			Contact:       "999111222",
			JobTitle:      "Mozo",
			LocationID:    s.LocationID,
			Active:        true,
			Mode:          "monthly",
			Rate:          150000,
			EffectiveFrom: today,
			WeekdayRates:  map[int]int64{},
		},
	})
	expect(rec, 201)
	var first identity.StaffSaveResult
	if err := json.Unmarshal(rec.Body.Bytes(), &first); err != nil {
		t.Fatal(err)
	}
	if first.UserID == "" || first.EmployeeID == "" || first.ID != first.UserID {
		t.Fatalf("expected linked user and employee IDs, got %+v", first)
	}

	// 2. Atomicity on failure: duplicate DNI rolls back user creation as well.
	rolledBackEmail := fmt.Sprintf("rollback-%d@example.test", suffix)
	expect(admin("POST", "/v1/admin/staff", identity.StaffInput{
		FullName: "Persona Duplicada",
		Access: &identity.StaffAccessInput{
			Email:       rolledBackEmail,
			Password:    "ClaveSegura123",
			Assignments: []identity.UserAssignment{{RoleID: waiterRole, LocationID: s.LocationID}},
		},
		Employment: &identity.StaffEmploymentInput{
			Document:      "DNI-1001",
			JobTitle:      "Mozo",
			LocationID:    s.LocationID,
			Active:        true,
			Mode:          "monthly",
			Rate:          150000,
			EffectiveFrom: today,
			WeekdayRates:  map[int]int64{},
		},
	}), 409)
	var leakedUsers int
	if err := pool.QueryRow(ctx, `SELECT count(*) FROM users WHERE organization_id=$1 AND email=$2`, s.OrganizationID, rolledBackEmail).Scan(&leakedUsers); err != nil {
		t.Fatal(err)
	}
	if leakedUsers != 0 {
		t.Fatalf("expected atomic rollback of user creation, found %d rows", leakedUsers)
	}

	// 3. Quota max_users = 2 (admin + Luis): employment-only staff must still succeed without consuming max_users.
	rec = admin("POST", "/v1/admin/staff", identity.StaffInput{
		FullName: "Rosa Lavaplatos",
		Employment: &identity.StaffEmploymentInput{
			Document:      "DNI-2002",
			Contact:       "988777666",
			JobTitle:      "Vajillero",
			LocationID:    s.LocationID,
			Active:        true,
			Mode:          "daily",
			Rate:          7000,
			EffectiveFrom: today,
			WeekdayRates:  map[int]int64{6: 8500},
		},
	})
	expect(rec, 201)
	var noAccess identity.StaffSaveResult
	if err := json.Unmarshal(rec.Body.Bytes(), &noAccess); err != nil {
		t.Fatal(err)
	}
	if noAccess.UserID != "" || noAccess.EmployeeID == "" || noAccess.ID != noAccess.EmployeeID {
		t.Fatalf("expected employment-only staff result, got %+v", noAccess)
	}

	// 4. Upgrading employment-only staff to have FudIA access is blocked when max_users is full.
	emailRosa := fmt.Sprintf("rosa-%d@example.test", suffix)
	expect(admin("PATCH", "/v1/admin/staff/"+noAccess.ID, identity.StaffInput{
		FullName: "Rosa Lavaplatos",
		Access: &identity.StaffAccessInput{
			Email:       emailRosa,
			Password:    "ClaveSegura123",
			Assignments: []identity.UserAssignment{{RoleID: waiterRole, LocationID: s.LocationID}},
		},
		Employment: &identity.StaffEmploymentInput{
			Document:      "DNI-2002",
			Contact:       "988777666",
			JobTitle:      "Vajillero",
			LocationID:    s.LocationID,
			Active:        true,
			Mode:          "daily",
			Rate:          7000,
			EffectiveFrom: today,
			WeekdayRates:  map[int]int64{6: 8500},
		},
	}), 409)

	// 5. Increase quota and upgrade Rosa in a single PATCH; preserves employeeId and attaches userId.
	exec(`UPDATE subscription_plans SET max_users=10 WHERE id=(SELECT plan_id FROM organization_subscriptions WHERE organization_id=$1)`, s.OrganizationID)
	rec = admin("PATCH", "/v1/admin/staff/"+noAccess.ID, identity.StaffInput{
		FullName: "Rosa Lavaplatos",
		Access: &identity.StaffAccessInput{
			Email:       emailRosa,
			Password:    "ClaveSegura123",
			Assignments: []identity.UserAssignment{{RoleID: waiterRole, LocationID: s.LocationID}},
		},
		Employment: &identity.StaffEmploymentInput{
			Document:      "DNI-2002",
			Contact:       "988777666",
			JobTitle:      "Ayudante de cocina",
			LocationID:    s.LocationID,
			Active:        true,
			Mode:          "daily",
			Rate:          7500,
			EffectiveFrom: today,
			WeekdayRates:  map[int]int64{6: 9000},
		},
	})
	expect(rec, 200)
	var upgraded identity.StaffSaveResult
	if err := json.Unmarshal(rec.Body.Bytes(), &upgraded); err != nil {
		t.Fatal(err)
	}
	if upgraded.UserID == "" || upgraded.EmployeeID != noAccess.EmployeeID {
		t.Fatalf("expected upgraded staff with preserved employeeId %s, got %+v", noAccess.EmployeeID, upgraded)
	}

	// 6. Create another employment-only person and verify GET /v1/admin/staff listing + status toggle.
	rec = admin("POST", "/v1/admin/staff", identity.StaffInput{
		FullName: "Carlos Cocina",
		Employment: &identity.StaffEmploymentInput{
			Document:      "DNI-3003",
			JobTitle:      "Cocinero",
			LocationID:    s.LocationID,
			Active:        true,
			Mode:          "hourly",
			Rate:          1800,
			EffectiveFrom: today,
			WeekdayRates:  map[int]int64{},
		},
	})
	expect(rec, 201)
	var cook identity.StaffSaveResult
	_ = json.Unmarshal(rec.Body.Bytes(), &cook)

	rec = admin("GET", "/v1/admin/staff?q=DNI-3003", nil)
	expect(rec, 200)
	var page identity.StaffPage
	if err := json.Unmarshal(rec.Body.Bytes(), &page); err != nil {
		t.Fatal(err)
	}
	if !page.AttendanceEnabled || len(page.Catalogs["modes"]) == 0 || page.Total != 1 || page.Items[0].HasAccess || page.Items[0].EmployeeID != cook.EmployeeID {
		t.Fatalf("unexpected staff search page: %+v", page)
	}

	// Toggle employment-only staff status to inactive.
	expect(admin("PATCH", "/v1/admin/staff/"+cook.ID+"/status", map[string]bool{"active": false}), 204)
	rec = admin("GET", "/v1/admin/staff?status=inactive", nil)
	expect(rec, 200)
	page = identity.StaffPage{}
	_ = json.Unmarshal(rec.Body.Bytes(), &page)
	if page.Total != 1 || page.Items[0].ID != cook.ID || page.Items[0].Active {
		t.Fatalf("expected Carlos Cocina inactive, got %+v", page)
	}

	// 7. Permission isolation: users.manage-only cannot write employment; attendance.manage-only cannot write access.
	var usersOnlyRole, attendanceOnlyRole, usersOnlyID, attendanceOnlyID string
	if err := pool.QueryRow(ctx, `INSERT INTO roles(organization_id,name,permissions,menu_access) VALUES($1,'Solo usuarios',ARRAY['users.read','users.manage'],ARRAY['usuarios']) RETURNING id::text`, s.OrganizationID).Scan(&usersOnlyRole); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO roles(organization_id,name,permissions,menu_access) VALUES($1,'Solo asistencias',ARRAY['attendance.read','attendance.manage'],ARRAY['personal']) RETURNING id::text`, s.OrganizationID).Scan(&attendanceOnlyRole); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO users(organization_id,email,full_name,password_hash) VALUES($1,$2,'Gestor usuarios','x') RETURNING id::text`, s.OrganizationID, fmt.Sprintf("uonly-%d@example.test", suffix)).Scan(&usersOnlyID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO users(organization_id,email,full_name,password_hash) VALUES($1,$2,'Gestor asistencias','x') RETURNING id::text`, s.OrganizationID, fmt.Sprintf("aonly-%d@example.test", suffix)).Scan(&attendanceOnlyID); err != nil {
		t.Fatal(err)
	}
	exec(`INSERT INTO user_roles(user_id,role_id,location_id) VALUES($1,$2,$3),($4,$5,$3)`, usersOnlyID, usersOnlyRole, s.LocationID, attendanceOnlyID, attendanceOnlyRole)

	uScope := s
	uScope.UserID = usersOnlyID
	uSession := companySession(t, api, uScope)
	expect(uSession("POST", "/v1/admin/staff", identity.StaffInput{
		FullName: "Bloqueado Laboral",
		Employment: &identity.StaffEmploymentInput{
			Document: "DNI-9991", JobTitle: "Cocina", LocationID: s.LocationID, Active: true, Mode: "monthly", Rate: 120000, EffectiveFrom: today, WeekdayRates: map[int]int64{},
		},
	}), 403)

	aScope := s
	aScope.UserID = attendanceOnlyID
	aSession := companySession(t, api, aScope)
	expect(aSession("POST", "/v1/admin/staff", identity.StaffInput{
		FullName: "Bloqueado Acceso",
		Access: &identity.StaffAccessInput{
			Email: fmt.Sprintf("blocked-%d@example.test", suffix), Password: "ClaveSegura123", Assignments: []identity.UserAssignment{{RoleID: waiterRole, LocationID: s.LocationID}},
		},
	}), 403)
}
