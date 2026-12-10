package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	app "github.com/foods-platform/foods-backend/internal/modules/attendance/application"
	d "github.com/foods-platform/foods-backend/internal/modules/attendance/domain"
	identity "github.com/foods-platform/foods-backend/internal/modules/identity/domain"
	"net/http/httptest"
	"strings"
	"sync"
	"testing"
	"time"
)

func attendancePtr[T any](v T) *T { return &v }
func TestAttendanceActualFlowsAndCashPersonnelPayments(t *testing.T) {
	api, s, role := seedIdentityAdministrator(t)
	ctx := context.Background()
	pool := api.db
	exec := func(sql string, args ...any) {
		t.Helper()
		if _, err := pool.Exec(ctx, sql, args...); err != nil {
			t.Fatal(err)
		}
	}
	exec(`UPDATE roles SET system_key='administrator',permissions=$2,menu_access=$3 WHERE id=$1`, role, identity.CompanyAdministratorPermissions, identity.CompanyAdministratorMenuAccess)
	exec(`INSERT INTO organization_modules(organization_id,module_key,active) VALUES($1,'personal',true),($1,'costos',true) ON CONFLICT(organization_id,module_key) DO UPDATE SET active=true`, s.OrganizationID)
	exec(`UPDATE locations SET timezone='America/Lima',latitude=-12,longitude=-77 WHERE id=$1`, s.LocationID)
	admin := companySession(t, api, s)
	expect := func(rec *httptest.ResponseRecorder, status int) {
		t.Helper()
		if rec.Code != status {
			t.Fatalf("status %d expected %d: %s", rec.Code, status, rec.Body.String())
		}
	}
	zone, _ := time.LoadLocation("America/Lima")
	now := time.Now().In(zone)
	today := now.Format("2006-01-02")
	tomorrow := now.AddDate(0, 0, 1).Format("2006-01-02")
	first := now.Format("2006-01-") + "01"
	last := time.Date(now.Year(), now.Month()+1, 0, 12, 0, 0, 0, zone).Format("2006-01-02")
	policy := d.Policy{RadiusMeters: attendancePtr(100.0), MaxAccuracyMeters: attendancePtr(30.0), ToleranceMinutes: attendancePtr(10), BreakMode: "none", MonthlyRule: "calendar_days", AbsenceRule: "none", PaymentApproval: attendancePtr(false)}
	expect(admin("POST", "/v1/admin/attendance/policies", d.PolicyVersion{EffectiveFrom: today, Policy: policy}), 204)
	var workerID, workerRole string
	if err := pool.QueryRow(ctx, `INSERT INTO users(organization_id,email,full_name,password_hash) VALUES($1,$2,'Colaborador asistencia','x') RETURNING id::text`, s.OrganizationID, fmt.Sprintf("attendance-%d@example.test", time.Now().UnixNano())).Scan(&workerID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO roles(organization_id,name,permissions,menu_access) VALUES($1,'Marca su asistencia',ARRAY['attendance.self'],ARRAY['personal']) RETURNING id::text`, s.OrganizationID).Scan(&workerRole); err != nil {
		t.Fatal(err)
	}
	exec(`INSERT INTO user_roles(user_id,role_id,location_id) VALUES($1,$2,$3)`, workerID, workerRole, s.LocationID)
	workerScope := s
	workerScope.UserID = workerID
	workerScope.Name = "Colaborador asistencia"
	worker := companySession(t, api, workerScope)
	employee := d.Employee{Document: "DNI-PRUEBA", Name: "Ana Quispe", UserID: workerID, Terms: []d.Terms{{EffectiveFrom: first, JobTitle: "Cocina", LocationID: s.LocationID, Active: true, Mode: "monthly", Rate: 150000, WeekdayRates: map[int]int64{}}}}
	rec := admin("POST", "/v1/admin/attendance/employees", employee)
	expect(rec, 200)
	var created struct {
		ID string `json:"id"`
	}
	_ = json.Unmarshal(rec.Body.Bytes(), &created)
	employee.ID = created.ID
	// Account linkage is optional, and a unique person cannot be duplicated.
	noAccount := employee
	noAccount.ID = ""
	noAccount.Document = "OTRA-PERSONA"
	noAccount.Name = "Colaborador sin cuenta"
	noAccount.UserID = ""
	expect(admin("POST", "/v1/admin/attendance/employees", noAccount), 200)
	expect(admin("POST", "/v1/admin/attendance/employees", employee), 409)
	expect(worker("POST", "/v1/admin/attendance/employees", noAccount), 403)
	weekday := int(now.AddDate(0, 0, 1).Weekday())
	schedule := app.ScheduleInput{Schedule: d.Schedule{EmployeeID: employee.ID, LocationID: s.LocationID, From: tomorrow, To: tomorrow, Slots: []d.Slot{{Weekday: weekday, Start: "08:00", End: "12:00"}, {Weekday: weekday, Start: "16:00", End: "20:00"}}}, Kind: "ordinary"}
	expect(admin("POST", "/v1/admin/attendance/schedules", schedule), 204)
	expect(admin("POST", "/v1/admin/attendance/schedules", schedule), 409)
	load := func(call func(string, string, any) *httptest.ResponseRecorder, from, to string) app.Workspace {
		t.Helper()
		rec := call("GET", "/v1/admin/attendance?from="+from+"&to="+to, nil)
		expect(rec, 200)
		var out app.Workspace
		if err := json.Unmarshal(rec.Body.Bytes(), &out); err != nil {
			t.Fatal(err)
		}
		return out
	}
	future := load(admin, tomorrow, tomorrow)
	if len(future.Rows) != 1 || len(future.Rows[0].Segments) != 2 {
		t.Fatalf("split schedule %+v", future.Rows)
	}
	journeyID := future.Rows[0].ID
	expect(worker("POST", "/v1/admin/attendance/journeys/"+journeyID+"/marks", app.MarkInput{Kind: "entry", Latitude: -12, Longitude: -77, Accuracy: 5}), 409)
	// Move the fixture clock interval to represent work that was programmed earlier.
	begin := now.Add(-15 * time.Minute)
	finish := now.Add(time.Hour)
	j := future.Rows[0].Journey
	j.Date = today
	j.Segments = []d.Segment{{Start: begin, End: finish}}
	encoded, _ := json.Marshal(j)
	exec(`UPDATE attendance_journeys SET work_date=$2::date,starts_at=$3,ends_at=$4,data=$5 WHERE id=$1`, journeyID, today, begin, finish, encoded)
	expect(worker("POST", "/v1/admin/attendance/journeys/"+journeyID+"/marks", app.MarkInput{Kind: "entry", Latitude: -13, Longitude: -77, Accuracy: 5}), 400)
	var count int
	if err := pool.QueryRow(ctx, `SELECT jsonb_array_length(data->'marks') FROM attendance_journeys WHERE id=$1`, journeyID).Scan(&count); err != nil || count != 0 {
		t.Fatalf("GPS persisted a mark: %d %v", count, err)
	}
	expect(worker("POST", "/v1/admin/attendance/journeys/"+journeyID+"/marks", app.MarkInput{Kind: "entry", Latitude: -12, Longitude: -77, Accuracy: 5}), 200)
	expect(worker("POST", "/v1/admin/attendance/journeys/"+journeyID+"/marks", app.MarkInput{Kind: "entry", Latitude: -12, Longitude: -77, Accuracy: 5}), 409)
	expect(worker("POST", "/v1/admin/attendance/journeys/"+journeyID+"/review", app.ReviewInput{Action: "correct", Reason: "Intento propio"}), 403)
	expect(worker("POST", "/v1/admin/attendance/journeys/"+journeyID+"/marks", app.MarkInput{Kind: "exit", Latitude: -12, Longitude: -77, Accuracy: 5}), 200)
	own := load(worker, today, today)
	if len(own.Employees) != 1 || len(own.Rows) != 1 || own.Rows[0].Calculation.LateMinutes < 15 {
		t.Fatalf("self scope and late minutes %+v", own.Rows)
	}
	// Daily corrections preserve the original marks and do not require a monthly close.
	correction := app.ReviewInput{Action: "correct", Reason: "Verificación diaria del supervisor", Marks: []d.Mark{{Kind: "entry", At: begin}, {Kind: "exit", At: now.Add(-time.Minute)}}}
	expect(admin("POST", "/v1/admin/attendance/journeys/"+journeyID+"/review", correction), 204)
	corrected := load(admin, today, today)
	if len(corrected.Rows[0].Marks) != 2 || len(corrected.Rows[0].Revisions) != 1 || corrected.Rows[0].Revisions[0].Reason != correction.Reason {
		t.Fatal("missing correction evidence")
	}
	expect(admin("POST", "/v1/admin/attendance/journeys/"+journeyID+"/review", app.ReviewInput{Action: "validate", Reason: "Jornada comprobada"}), 204)
	expect(admin("POST", "/v1/admin/attendance/settlements", app.SettlementInput{EmployeeID: employee.ID, From: first, To: last}), 204)
	ledger := load(admin, first, last)
	if len(ledger.Balances) != 1 || ledger.Balances[0].Amount != 150000 {
		t.Fatalf("monthly payable %+v", ledger.Balances)
	}
	payable := ledger.Balances[0].ID
	expect(admin("POST", "/v1/admin/attendance/settlements", app.SettlementInput{EmployeeID: employee.ID, From: first, To: last}), 409)
	expect(admin("POST", "/v1/admin/attendance/journeys/"+journeyID+"/review", correction), 204)
	if !load(admin, first, last).Balances[0].NeedsReview {
		t.Fatal("correction must flag remuneration for revalidation")
	}
	expect(admin("POST", "/v1/admin/attendance/journeys/"+journeyID+"/review", app.ReviewInput{Action: "validate", Reason: "Corrección comprobada"}), 204)
	expect(admin("POST", "/v1/admin/attendance/settlements", app.SettlementInput{EmployeeID: employee.ID, From: first, To: last}), 204)
	// Two payment methods, partial disbursements, and only cash affects the drawer.
	register := admin("POST", "/v1/admin/cash-registers", map[string]any{"name": "Caja personal"})
	expect(register, 201)
	var cr struct{ ID string }
	_ = json.Unmarshal(register.Body.Bytes(), &cr)
	opening := admin("POST", "/v1/admin/cash-shifts", map[string]any{"cashRegisterId": cr.ID, "openingAmount": 2000})
	expect(opening, 201)
	var shift struct{ ID string }
	_ = json.Unmarshal(opening.Body.Bytes(), &shift)
	payPath := "/v1/admin/cash-shifts/" + shift.ID + "/personnel-payments"
	expect(admin("POST", payPath, map[string]any{"payableId": payable, "amount": 50000, "paymentMethod": "cash", "action": "pay"}), 200)
	var electronic string
	if err := pool.QueryRow(ctx, `UPDATE payment_methods SET expenses_enabled=true WHERE organization_id=$1 AND code=(SELECT code FROM payment_methods WHERE organization_id=$1 AND NOT affects_cash LIMIT 1) RETURNING code`, s.OrganizationID).Scan(&electronic); err != nil {
		t.Fatal(err)
	}
	expect(admin("POST", payPath, map[string]any{"payableId": payable, "amount": 25000, "paymentMethod": electronic, "action": "pay"}), 200)
	paid := load(admin, first, last)
	if paid.Balances[0].Paid != 75000 || paid.Balances[0].Pending != 75000 || len(paid.Balances[0].Payments) != 2 {
		t.Fatalf("partial balance %+v", paid.Balances)
	}
	var expenseSum float64
	var expenses int
	if err := pool.QueryRow(ctx, `SELECT count(*),sum(amount)::float8 FROM expenses WHERE organization_id=$1`, s.OrganizationID).Scan(&expenses, &expenseSum); err != nil || expenses != 2 || expenseSum != 750 {
		t.Fatalf("expense linkage %d %.2f %v", expenses, expenseSum, err)
	}
	var cashOut float64
	if err := pool.QueryRow(ctx, `SELECT sum(amount)::float8 FROM cash_movements WHERE shift_id=$1 AND movement_type='expense'`, shift.ID).Scan(&cashOut); err != nil || cashOut != 500 {
		t.Fatalf("electronic deducted cash: %f %v", cashOut, err)
	}
	expect(admin("POST", payPath, map[string]any{"payableId": payable, "amount": 75001, "paymentMethod": "cash", "action": "pay"}), 409)
	// Concurrent final abonos serialize on the obligation: exactly one wins.
	statuses := make(chan int, 2)
	var wg sync.WaitGroup
	for i := 0; i < 2; i++ {
		wg.Add(1)
		go func() {
			defer wg.Done()
			statuses <- admin("POST", payPath, map[string]any{"payableId": payable, "amount": 75000, "paymentMethod": electronic, "action": "pay"}).Code
		}()
	}
	wg.Wait()
	close(statuses)
	ok, conflicts := 0, 0
	for status := range statuses {
		if status == 200 {
			ok++
		}
		if status == 409 {
			conflicts++
		}
	}
	if ok != 1 || conflicts != 1 {
		t.Fatalf("concurrent pay %d/%d", ok, conflicts)
	}
	// A distinct work location owns both the journey and its cost.
	second := seedCompanyLocation(t, api, s, "Cobertura")
	otherScope := s
	otherScope.LocationID = second
	otherCall := companySession(t, api, otherScope)
	exec(`UPDATE locations SET timezone='America/Lima',latitude=-12,longitude=-77 WHERE id=$1`, second)
	event := schedule
	event.LocationID = second
	event.Kind = "eventual"
	event.Activity = "Evento en otro local"
	event.Amount = 5000
	event.Slots = []d.Slot{{Weekday: weekday, Start: "21:00", End: "22:00"}}
	expect(otherCall("POST", "/v1/admin/attendance/schedules", event), 204)
	bview := load(otherCall, tomorrow, tomorrow)
	if len(bview.Rows) != 1 || bview.Rows[0].Kind != "eventual" || bview.Rows[0].LocationID != second {
		t.Fatalf("cross local %+v", bview.Rows)
	}
	if len(load(admin, tomorrow, tomorrow).Rows) != 0 {
		t.Fatal("coverage duplicated in primary local")
	}
	expect(admin("POST", "/v1/admin/attendance/journeys/"+bview.Rows[0].ID+"/review", app.ReviewInput{Action: "validate", Reason: "Local incorrecto"}), 404)
	// The actual work local supplies GPS and owns an immediately payable jornal.
	exec(`UPDATE locations SET latitude=-13,longitude=-78 WHERE id=$1`, second)
	exec(`INSERT INTO user_roles(user_id,role_id,location_id) VALUES($1,$2,$3)`, workerID, workerRole, second)
	workerB := workerScope
	workerB.LocationID = second
	markB := companySession(t, api, workerB)
	eventJourney := bview.Rows[0].Journey
	eventJourney.Date = today
	eventJourney.Segments = []d.Segment{{Start: time.Now().Add(-time.Minute), End: time.Now().Add(time.Hour)}}
	eventBytes, _ := json.Marshal(eventJourney)
	exec(`UPDATE attendance_journeys SET work_date=$2::date,starts_at=$3,ends_at=$4,data=$5 WHERE id=$1`, eventJourney.ID, today, eventJourney.Segments[0].Start, eventJourney.Segments[0].End, eventBytes)
	expect(markB("POST", "/v1/admin/attendance/journeys/"+eventJourney.ID+"/marks", app.MarkInput{Kind: "entry", Latitude: -12, Longitude: -77, Accuracy: 5}), 400)
	expect(markB("POST", "/v1/admin/attendance/journeys/"+eventJourney.ID+"/marks", app.MarkInput{Kind: "entry", Latitude: -13, Longitude: -78, Accuracy: 5}), 200)
	expect(markB("POST", "/v1/admin/attendance/journeys/"+eventJourney.ID+"/marks", app.MarkInput{Kind: "exit", Latitude: -13, Longitude: -78, Accuracy: 5}), 200)
	expect(otherCall("POST", "/v1/admin/attendance/journeys/"+eventJourney.ID+"/review", app.ReviewInput{Action: "validate", Reason: "Jornal ejecutado y comprobado"}), 204)
	eventView := load(otherCall, today, today)
	if len(eventView.Balances) != 1 || eventView.Balances[0].Amount != 5000 || eventView.Balances[0].Kind != "eventual" {
		t.Fatalf("jornal payable %+v", eventView.Balances)
	}
	approvalPolicy := d.Policy{PaymentApproval: attendancePtr(true)}
	expect(otherCall("POST", "/v1/admin/attendance/policies", d.PolicyVersion{LocationID: second, EffectiveFrom: today, Policy: approvalPolicy}), 204)
	crBRec := otherCall("POST", "/v1/admin/cash-registers", map[string]any{"name": "Caja cobertura"})
	expect(crBRec, 201)
	var crB struct{ ID string }
	_ = json.Unmarshal(crBRec.Body.Bytes(), &crB)
	shiftBRec := otherCall("POST", "/v1/admin/cash-shifts", map[string]any{"cashRegisterId": crB.ID, "openingAmount": 100})
	expect(shiftBRec, 201)
	var shiftB struct{ ID string }
	_ = json.Unmarshal(shiftBRec.Body.Bytes(), &shiftB)
	bPayPath := "/v1/admin/cash-shifts/" + shiftB.ID + "/personnel-payments"
	bPay := map[string]any{"payableId": eventView.Balances[0].ID, "amount": 5000, "paymentMethod": electronic, "action": "request"}
	reqRec := otherCall("POST", bPayPath, bPay)
	expect(reqRec, 200)
	var request struct{ ID string }
	_ = json.Unmarshal(reqRec.Body.Bytes(), &request)
	expect(otherCall("POST", "/v1/admin/personnel-payment-requests/"+request.ID+"/decision", map[string]any{"decision": "approved", "reason": "Solicitud propia"}), 403)
	// A second authorized actor receives the existing bell and decides once.
	var approverID, approverRole string
	if err := pool.QueryRow(ctx, `INSERT INTO users(organization_id,email,full_name,password_hash) VALUES($1,$2,'Aprobador personal','x') RETURNING id::text`, s.OrganizationID, fmt.Sprintf("approver-%d@example.test", time.Now().UnixNano())).Scan(&approverID); err != nil {
		t.Fatal(err)
	}
	if err := pool.QueryRow(ctx, `INSERT INTO roles(organization_id,name,permissions,menu_access) VALUES($1,'Aprobador personal',ARRAY['personnel.approve','cash.read'],ARRAY['caja']) RETURNING id::text`, s.OrganizationID).Scan(&approverRole); err != nil {
		t.Fatal(err)
	}
	exec(`INSERT INTO user_roles(user_id,role_id,location_id) VALUES($1,$2,$3)`, approverID, approverRole, second)
	approverScope := otherScope
	approverScope.UserID = approverID
	approver := companySession(t, api, approverScope)
	notice := approver("GET", "/v1/admin/notices", nil)
	expect(notice, 200)
	if !strings.Contains(notice.Body.String(), "personnel_approval") {
		t.Fatalf("missing existing bell notice %s", notice.Body.String())
	}
	expect(approver("POST", "/v1/admin/personnel-payment-requests/"+request.ID+"/decision", map[string]any{"decision": "approved", "reason": "Trabajo y monto verificados"}), 204)
	if got := load(otherCall, today, today).Balances[0].Paid; got != 0 {
		t.Fatalf("approval disbursed %d", got)
	}
	bPay["action"] = "pay"
	bPay["requestId"] = request.ID
	expect(otherCall("POST", bPayPath, bPay), 200)
	expect(otherCall("POST", bPayPath, bPay), 409)
	if got := load(otherCall, today, today).Balances[0].Pending; got != 0 {
		t.Fatalf("jornal balance %d", got)
	}
	var bExpenses, bCash int
	if err := pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM expenses WHERE organization_id=$1 AND location_id=$2),(SELECT count(*) FROM cash_movements WHERE shift_id=$3 AND movement_type='expense')`, s.OrganizationID, second, shiftB.ID).Scan(&bExpenses, &bCash); err != nil || bExpenses != 0 || bCash != 0 {
		t.Fatalf("electronic jornal classified incorrectly %d %d %v", bExpenses, bCash, err)
	}
	foreign := seedInventoryScope(t, pool)
	// Annual official calendar and an unscheduled holiday preserve real evidence.
	expect(admin("POST", "/v1/admin/attendance/holidays", app.HolidayImport{Year: now.Year(), Source: "https://www.gob.pe/feriados", Items: []app.Holiday{{Date: today, Name: "Feriado de prueba oficial"}}}), 204)
	calendar := admin("GET", fmt.Sprintf("/v1/admin/attendance/holidays?year=%d", now.Year()), nil)
	expect(calendar, 200)
	if !strings.Contains(calendar.Body.String(), "Feriado de prueba oficial") {
		t.Fatal("annual calendar missing")
	}
	var holidayUser string
	if err := pool.QueryRow(ctx, `INSERT INTO users(organization_id,email,full_name,password_hash) VALUES($1,$2,'Trabajo feriado','x') RETURNING id::text`, s.OrganizationID, fmt.Sprintf("holiday-%d@example.test", time.Now().UnixNano())).Scan(&holidayUser); err != nil {
		t.Fatal(err)
	}
	exec(`INSERT INTO user_roles(user_id,role_id,location_id) VALUES($1,$2,$3)`, holidayUser, workerRole, s.LocationID)
	holidayEmployee := employee
	holidayEmployee.ID = ""
	holidayEmployee.Document = "FERIADO-PRUEBA"
	holidayEmployee.UserID = holidayUser
	holidayEmployee.Name = "Trabajo feriado"
	expect(admin("POST", "/v1/admin/attendance/employees", holidayEmployee), 200)
	holidayScope := workerScope
	holidayScope.UserID = holidayUser
	holidayCall := companySession(t, api, holidayScope)
	holidayRec := holidayCall("POST", "/v1/admin/attendance/holiday-marks", app.MarkInput{Kind: "entry", Latitude: -12, Longitude: -77, Accuracy: 5})
	expect(holidayRec, 200)
	var holidayJourney d.Journey
	_ = json.Unmarshal(holidayRec.Body.Bytes(), &holidayJourney)
	if !holidayJourney.Unscheduled || holidayJourney.Holiday == "" || len(holidayJourney.Marks) != 1 {
		t.Fatalf("holiday evidence %+v", holidayJourney)
	}
	expect(holidayCall("POST", "/v1/admin/attendance/journeys/"+holidayJourney.ID+"/marks", app.MarkInput{Kind: "exit", Latitude: -12, Longitude: -77, Accuracy: 5}), 200)
	expect(admin("POST", "/v1/admin/attendance/journeys/"+holidayJourney.ID+"/review", app.ReviewInput{Action: "validate", Reason: "Evidencia revisada, valorización pendiente"}), 204)
	// Justification and remuneration remain independently auditable.
	absence := holidayJourney
	absence.ID = ""
	absence.Unscheduled = false
	absence.Holiday = ""
	absence.Date = now.AddDate(0, 0, -1).Format("2006-01-02")
	absence.Segments = []d.Segment{{Start: now.Add(-25 * time.Hour), End: now.Add(-24 * time.Hour)}}
	absence.Marks = []d.Mark{}
	absence.Revisions = []d.Revision{}
	absence.Validated = false
	absenceBytes, _ := json.Marshal(absence)
	var absenceID string
	if err := pool.QueryRow(ctx, `INSERT INTO attendance_journeys(organization_id,location_id,employee_id,work_date,starts_at,ends_at,kind,data,created_by) VALUES($1,$2,$3,$4::date,$5,$6,'ordinary',$7,$8) RETURNING id::text`, s.OrganizationID, s.LocationID, holidayJourney.EmployeeID, absence.Date, absence.Segments[0].Start, absence.Segments[0].End, absenceBytes, s.UserID).Scan(&absenceID); err != nil {
		t.Fatal(err)
	}
	expect(admin("POST", "/v1/admin/attendance/journeys/"+absenceID+"/review", app.ReviewInput{Action: "justify", Reason: "Emergencia familiar documentada", Justified: true, PaidAbsence: false}), 204)
	absenceView := load(admin, absence.Date, absence.Date)
	foundAbsence := false
	for _, row := range absenceView.Rows {
		if row.ID == absenceID {
			foundAbsence = true
			if !row.Justified || row.PaidAbsence || row.Calculation.Status != "justified" || len(row.Revisions) != 1 {
				t.Fatalf("justification %+v", row)
			}
		}
	}
	if !foundAbsence {
		t.Fatal("missing justified absence")
	}
	foreignCall := companySession(t, api, foreign)
	rec = foreignCall("GET", "/v1/admin/attendance?from="+first+"&to="+last, nil)
	if rec.Code == 200 && strings.Contains(rec.Body.String(), employee.Name) {
		t.Fatal("cross tenant data leaked")
	}
}

func TestAttendanceSchedulesPaginationAndScopedViews(t *testing.T) {
	api, s, role := seedIdentityAdministrator(t)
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
	exec(`UPDATE locations SET timezone='America/Lima',latitude=-12,longitude=-77 WHERE id=$1`, s.LocationID)
	admin := companySession(t, api, s)
	expect := func(rec *httptest.ResponseRecorder, status int) {
		t.Helper()
		if rec.Code != status {
			t.Fatalf("status %d expected %d: %s", rec.Code, status, rec.Body.String())
		}
	}
	zone, _ := time.LoadLocation("America/Lima")
	now := time.Now().In(zone)
	today := now.Format("2006-01-02")
	tomorrow := now.AddDate(0, 0, 1).Format("2006-01-02")
	weekEnd := now.AddDate(0, 0, 14).Format("2006-01-02")
	first := now.Format("2006-01-") + "01"

	createEmp := func(doc, name, title string) string {
		t.Helper()
		emp := d.Employee{
			Document: doc,
			Name:     name,
			Terms:    []d.Terms{{EffectiveFrom: first, JobTitle: title, LocationID: s.LocationID, Active: true, Mode: "monthly", Rate: 150000, WeekdayRates: map[int]int64{}}},
		}
		rec := admin("POST", "/v1/admin/attendance/employees", emp)
		expect(rec, 200)
		var created struct {
			ID string `json:"id"`
		}
		_ = json.Unmarshal(rec.Body.Bytes(), &created)
		return created.ID
	}

	anaID := createEmp("DNI 10000001", "Ana Quispe", "Cocina")
	_ = createEmp("DNI 10000002", "Bruno Paredes", "Salón")
	weekday := int(now.AddDate(0, 0, 1).Weekday())
	sched := app.ScheduleInput{
		Schedule: d.Schedule{
			EmployeeID: anaID,
			LocationID: s.LocationID,
			From:       tomorrow,
			To:         tomorrow,
			Slots:      []d.Slot{{Weekday: weekday, Start: "09:00", End: "13:00"}, {Weekday: weekday, Start: "14:00", End: "18:00"}},
		},
		Kind: "ordinary",
	}
	expect(admin("POST", "/v1/admin/attendance/schedules", sched), 204)

	pageRec := admin("GET", "/v1/admin/attendance/schedules?page=1&pageSize=1&from="+today+"&to="+weekEnd, nil)
	expect(pageRec, 200)
	var page1 app.SchedulePage
	if err := json.Unmarshal(pageRec.Body.Bytes(), &page1); err != nil {
		t.Fatal(err)
	}
	if page1.Total != 2 || len(page1.Items) != 1 || !page1.HasEmployees || page1.Page != 1 || page1.PageSize != 1 || len(page1.ActiveEmployees) != 2 {
		t.Fatalf("unexpected page1 %+v", page1)
	}
	if page1.Items[0].Employee.ID != anaID || page1.Items[0].Pattern != "09:00–13:00 · 14:00–18:00" || page1.Items[0].PlannedMinutes != 480 || page1.Items[0].ShiftsCount != 1 {
		t.Fatalf("unexpected schedule summary %+v", page1.Items[0])
	}

	searchRec := admin("GET", "/v1/admin/attendance/schedules?q=Bruno&page=1&pageSize=10&from="+today+"&to="+weekEnd, nil)
	expect(searchRec, 200)
	var searched app.SchedulePage
	if err := json.Unmarshal(searchRec.Body.Bytes(), &searched); err != nil {
		t.Fatal(err)
	}
	if searched.Total != 1 || len(searched.Items) != 1 || searched.Items[0].Employee.Name != "Bruno Paredes" || searched.Items[0].ShiftsCount != 0 {
		t.Fatalf("unexpected search page %+v", searched)
	}

	calRec := admin("GET", "/v1/admin/attendance?from="+today+"&to="+weekEnd+"&view=calendar&employeeId="+anaID, nil)
	expect(calRec, 200)
	var calView app.Workspace
	if err := json.Unmarshal(calRec.Body.Bytes(), &calView); err != nil {
		t.Fatal(err)
	}
	if len(calView.Employees) != 1 || calView.Employees[0].ID != anaID || len(calView.Rows) != 1 || len(calView.Summaries) != 0 || len(calView.Balances) != 0 {
		t.Fatalf("calendar view should scope employee and skip summaries/balances: %+v", calView)
	}

	marksRec := admin("GET", "/v1/admin/attendance?from="+today+"&to="+tomorrow+"&view=marks", nil)
	expect(marksRec, 200)
	var marksView app.Workspace
	if err := json.Unmarshal(marksRec.Body.Bytes(), &marksView); err != nil {
		t.Fatal(err)
	}
	if len(marksView.Summaries) != 0 || len(marksView.Balances) != 0 || len(marksView.Users) != 0 || len(marksView.Locations) != 0 {
		t.Fatalf("marks view should omit summaries/balances/directory: %+v", marksView)
	}
}
