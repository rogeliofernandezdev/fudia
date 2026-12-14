package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"sync"
	"testing"

	billing "github.com/foods-platform/foods-backend/internal/modules/billing/domain"
)

func TestBenefitMemberBatchIsAtomicScopedAndIdempotent(t *testing.T) {
	f := benefitFixture(t)
	ctx := context.Background()
	h := f.api.handlers.Benefits
	createGroup := func(name string) billing.BenefitGroup {
		response := f.call(h.Group, "POST", fmt.Sprintf(`{"name":%q,"percentage":"15","active":true}`, name), nil, "group-"+strings.ReplaceAll(name, " ", "-"))
		f.expect(response, 200)
		return testJSON[billing.BenefitGroup](t, response)
	}
	group, otherGroup := createGroup("Convenios"), createGroup("Otro grupo")
	sequence := 0
	company := func(org scope, name string, active bool) string {
		sequence++
		var id string
		doc := fmt.Sprintf("20%09d", sequence)
		err := f.pool.QueryRow(ctx, `INSERT INTO third_parties(organization_id,name,country_code,document_type,document_number,document_normalized,active,created_by,updated_by)
   VALUES($1,$2,'PE','RUC',$3,$3,$4,$5,$5) RETURNING id::text`, org.OrganizationID, name, doc, active, org.UserID).Scan(&id)
		if err != nil {
			t.Fatal(err)
		}
		return id
	}
	first, second, third := company(f.s, "Empresa Alameda", true), company(f.s, "Empresa Costa Verde", true), company(f.s, "Empresa Miraflores", true)
	var employee string
	if err := f.pool.QueryRow(ctx, `INSERT INTO attendance_employees(organization_id,document,data) VALUES($1,'staff-batch',jsonb_build_object('name','María Quispe','terms','[]'::jsonb)) RETURNING id::text`, f.s.OrganizationID).Scan(&employee); err != nil {
		t.Fatal(err)
	}
	body := func(changes []billing.BenefitMemberChange) string {
		raw, err := json.Marshal(map[string]any{"changes": changes})
		if err != nil {
			t.Fatal(err)
		}
		return string(raw)
	}
	add := func(kind, id string) billing.BenefitMemberChange {
		return billing.BenefitMemberChange{Kind: kind, SubjectID: id, Active: true}
	}
	count := func(id string) int {
		var n int
		if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM benefit_memberships WHERE organization_id=$1 AND third_party_id=$2`, f.s.OrganizationID, id).Scan(&n); err != nil {
			t.Fatal(err)
		}
		return n
	}
	input := body([]billing.BenefitMemberChange{add("external", first), add("staff", employee)})
	response := f.call(h.Members, "PUT", input, map[string]string{"id": group.ID}, "mixed-batch")
	f.expect(response, 200)
	if testJSON[map[string]int](t, response)["updated"] != 2 {
		t.Fatal(response.Body.String())
	}
	var eventsBefore, eventsAfter int
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM benefit_events WHERE organization_id=$1 AND action='member.updated'`, f.s.OrganizationID).Scan(&eventsBefore); err != nil {
		t.Fatal(err)
	}
	f.expect(f.call(h.Members, "PUT", input, map[string]string{"id": group.ID}, "mixed-batch"), 200)
	if err := f.pool.QueryRow(ctx, `SELECT count(*) FROM benefit_events WHERE organization_id=$1 AND action='member.updated'`, f.s.OrganizationID).Scan(&eventsAfter); err != nil || eventsAfter != eventsBefore {
		t.Fatalf("duplicate audit on retry: %d %d %v", eventsBefore, eventsAfter, err)
	}
	remove := billing.BenefitMemberChange{Kind: "external", SubjectID: first, Active: false, ExpectedGroupID: group.ID, ExpectedActive: true}
	f.expect(f.call(h.Members, "PUT", body([]billing.BenefitMemberChange{remove, add("external", second)}), map[string]string{"id": group.ID}, "replace-batch"), 200)
	otherScope := seedInventoryScope(t, f.pool)
	foreign := company(otherScope, "Empresa ajena", true)
	f.expect(f.call(h.Members, "PUT", body([]billing.BenefitMemberChange{add("external", third), add("external", foreign)}), map[string]string{"id": group.ID}, "foreign-batch"), 409)
	if count(third) != 0 {
		t.Fatal("foreign batch partially persisted")
	}
	f.expect(f.call(h.Member, "PUT", fmt.Sprintf(`{"kind":"external","subjectId":%q,"groupId":%q,"active":true}`, first, otherGroup.ID), nil, "external-change"), 200)
	stale := billing.BenefitMemberChange{Kind: "external", SubjectID: first, Active: true, ExpectedGroupID: group.ID, ExpectedActive: false}
	f.expect(f.call(h.Members, "PUT", body([]billing.BenefitMemberChange{add("external", third), stale}), map[string]string{"id": group.ID}, "stale-batch"), 409)
	if count(third) != 0 {
		t.Fatal("stale batch partially persisted")
	}
	inactive := company(f.s, "Empresa inactiva", false)
	f.expect(f.call(h.Members, "PUT", body([]billing.BenefitMemberChange{add("external", third), add("external", inactive)}), map[string]string{"id": group.ID}, "inactive-owner-batch"), 409)
	if count(third) != 0 {
		t.Fatal("inactive owner batch partially persisted")
	}
	if _, err := f.pool.Exec(ctx, `UPDATE benefit_groups SET active=false WHERE organization_id=$1 AND id=$2`, f.s.OrganizationID, group.ID); err != nil {
		t.Fatal(err)
	}
	f.expect(f.call(h.Members, "PUT", body([]billing.BenefitMemberChange{add("external", third)}), map[string]string{"id": group.ID}, "inactive-group-batch"), 409)
	removeStaff := billing.BenefitMemberChange{Kind: "staff", SubjectID: employee, Active: false, ExpectedGroupID: group.ID, ExpectedActive: true}
	f.expect(f.call(h.Members, "PUT", body([]billing.BenefitMemberChange{removeStaff}), map[string]string{"id": group.ID}, "remove-inactive-group"), 200)
	concurrentBody := body([]billing.BenefitMemberChange{add("external", third)})
	results := make(chan int, 2)
	var pending sync.WaitGroup
	for _, key := range []string{"concurrent-one", "concurrent-two"} {
		pending.Add(1)
		go func(key string) {
			defer pending.Done()
			results <- f.call(h.Members, "PUT", concurrentBody, map[string]string{"id": otherGroup.ID}, key).Code
		}(key)
	}
	pending.Wait()
	close(results)
	codes := map[int]int{}
	for code := range results {
		codes[code]++
	}
	if codes[200] != 1 || codes[409] != 1 || count(third) != 1 {
		t.Fatalf("concurrent batch: %v", codes)
	}
	previous := f.s
	f.s = otherScope
	f.expect(f.call(h.Members, "PUT", concurrentBody, map[string]string{"id": otherGroup.ID}, "forbidden-batch"), 403)
	f.s = previous
}
