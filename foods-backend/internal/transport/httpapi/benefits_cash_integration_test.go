package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"strings"
	"testing"

	billing "github.com/foods-platform/foods-backend/internal/modules/billing/application"
	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
)

func TestBenefitsCourtesyExpenseAndCashSnapshot(t *testing.T) {
	f := benefitFixture(t)
	order, item := benefitOrder(f)
	detail := benefitDetail(f, order)
	var shift string
	if err := f.pool.QueryRow(context.Background(), `SELECT id::text FROM cash_shifts WHERE organization_id=$1 AND location_id=$2 AND status='open'`, f.s.OrganizationID, f.s.LocationID).Scan(&shift); err != nil {
		t.Fatal(err)
	}
	body := fmt.Sprintf(`{"kind":"courtesy","version":%q,"reasonId":"management","items":[{"orderItemId":%q,"qty":"1"}]}`, detail.Order.Version, item)
	h := f.api.handlers.Benefits
	first := f.call(h.Apply, "POST", body, map[string]string{"id": order}, "courtesy-expense")
	f.expect(first, 200)
	f.expect(f.call(h.Apply, "POST", body, map[string]string{"id": order}, "courtesy-expense"), 200)
	var expenseID, amount, paymentMethod, sourceShift string
	var count, movements int
	err := f.pool.QueryRow(context.Background(), `SELECT count(*)::int,min(e.id::text),min(e.amount::text),COALESCE(min(e.payment_method),''),min(b.cash_shift_id::text) FROM expenses e JOIN order_benefits b ON b.id=e.benefit_id AND b.organization_id=e.organization_id WHERE b.order_id=$1`, order).Scan(&count, &expenseID, &amount, &paymentMethod, &sourceShift)
	if err != nil || count != 1 || amount != "18.00" || paymentMethod != "" || sourceShift != shift {
		t.Fatalf("expense count=%d amount=%s method=%s shift=%s: %v", count, amount, paymentMethod, sourceShift, err)
	}
	list := f.call(f.api.handlers.Expenses.ListExpenses, "GET", "", nil, "")
	f.expect(list, 200)
	var expenses billing.ExpensePage
	if err = json.Unmarshal(list.Body.Bytes(), &expenses); err != nil {
		t.Fatal(err)
	}
	if len(expenses.Items) != 1 || expenses.Items[0].SourceType != "courtesy" || expenses.Items[0].OrderCode == "" || expenses.Items[0].CashShiftOpen {
		t.Fatalf("wrong expense projection: %s", list.Body.String())
	}
	blocked := f.call(f.api.handlers.Expenses.VoidExpense, "POST", `{"reason":"No debe generar efectivo"}`, map[string]string{"id": expenseID}, "direct-expense-void")
	f.expect(blocked, 409)
	if !strings.Contains(blocked.Body.String(), "expense_managed_by_benefit") {
		t.Fatal(blocked.Body.String())
	}
	readReport := func() domain.CashShiftReport {
		t.Helper()
		w := f.call(f.api.getCashShiftReport, "GET", "", map[string]string{"id": shift}, "")
		f.expect(w, 200)
		var report domain.CashShiftReport
		if err := json.Unmarshal(w.Body.Bytes(), &report); err != nil {
			t.Fatal(err)
		}
		return report
	}
	report := readReport()
	if report.Benefits == nil || report.Benefits.Courtesies != "30.00" || report.Benefits.KnownCourtesyCost != "18.000000" || report.CollectedAmount != "0" || report.Shift.ExpectedAmount != "100.00" {
		t.Fatalf("wrong courtesy report: %+v / %+v", report.Benefits, report.Shift)
	}
	detail = benefitDetail(f, order)
	f.expect(f.call(h.Void, "POST", fmt.Sprintf(`{"version":%q,"reason":"Cortesía corregida"}`, detail.Order.Version), map[string]string{"id": order, "benefitId": detail.Benefits[0].ID}, "courtesy-expense-void"), 200)
	var status string
	if err = f.pool.QueryRow(context.Background(), `SELECT status FROM expenses WHERE id=$1`, expenseID).Scan(&status); err != nil || status != "void" {
		t.Fatalf("expense void: %s %v", status, err)
	}
	report = readReport()
	if report.Benefits.Courtesies != "0" || report.Benefits.KnownCourtesyCost != "0" || !report.Benefits.Entries[0].Voided {
		t.Fatalf("void totals: %+v", report.Benefits)
	}
	detail = benefitDetail(f, order)
	f.expect(f.call(h.Apply, "POST", fmt.Sprintf(`{"kind":"courtesy","version":%q,"reasonId":"management","all":true}`, detail.Order.Version), map[string]string{"id": order}, "full-courtesy-expense"), 200)
	if err = f.pool.QueryRow(context.Background(), `SELECT count(*)::int FROM cash_movements WHERE organization_id=$1`, f.s.OrganizationID).Scan(&movements); err != nil || movements != 0 {
		t.Fatalf("fictitious movements: %d %v", movements, err)
	}
	f.expect(f.call(f.api.closeCashShift, "POST", `{"countedAmount":100,"note":"Conteo sin egresos ficticios","counts":[]}`, map[string]string{"id": shift}, "close-benefit-shift"), 200)
	report = readReport()
	if !report.Persisted || report.Benefits == nil || report.Benefits.Courtesies != "60.00" || report.Benefits.KnownCourtesyCost != "36.000000" || len(report.Payments) != 0 || report.Shift.ExpenseAmount != "0" {
		t.Fatalf("closed snapshot: persisted=%v benefits=%+v cashExpenses=%s", report.Persisted, report.Benefits, report.Shift.ExpenseAmount)
	}
}

func TestBenefitsUnknownPreparationCostCreatesNoInventedExpense(t *testing.T) {
	f := benefitFixture(t)
	order, _ := benefitOrder(f)
	if _, err := f.pool.Exec(context.Background(), `DELETE FROM order_item_cost_snapshots WHERE order_item_id IN (SELECT id FROM order_items WHERE order_id=$1)`, order); err != nil {
		t.Fatal(err)
	}
	detail := benefitDetail(f, order)
	f.expect(f.call(f.api.handlers.Benefits.Apply, "POST", fmt.Sprintf(`{"kind":"courtesy","version":%q,"reasonId":"management","all":true}`, detail.Order.Version), map[string]string{"id": order}, "unknown-cost"), 200)
	var count int
	if err := f.pool.QueryRow(context.Background(), `SELECT count(*)::int FROM expenses WHERE organization_id=$1`, f.s.OrganizationID).Scan(&count); err != nil || count != 0 {
		t.Fatalf("invented expense %d %v", count, err)
	}
}

func TestBenefitsApplyBeforeShiftSelection(t *testing.T) {
	f := benefitFixture(t)
	ctx := context.Background()
	if _, err := f.pool.Exec(ctx, `UPDATE roles SET system_key='administrator' WHERE organization_id=$1 AND name='Cajero de prueba'`, f.s.OrganizationID); err != nil {
		t.Fatal(err)
	}
	var shiftID string
	if err := f.pool.QueryRow(ctx, `
 WITH cashier AS (
  INSERT INTO users(organization_id,email,full_name,password_hash)
  VALUES($1,gen_random_uuid()||'@example.test','Cajero de segunda caja','test') RETURNING id
 ), register AS (
  INSERT INTO cash_registers(organization_id,location_id,name,created_by)
  VALUES($1,$2,'Segunda caja',$3) RETURNING id
 )
 INSERT INTO cash_shifts(organization_id,location_id,cash_register_id,opened_by,business_date)
 SELECT $1,$2,register.id,cashier.id,current_date FROM register,cashier RETURNING id::text`, f.s.OrganizationID, f.s.LocationID, f.s.UserID).Scan(&shiftID); err != nil {
		t.Fatal(err)
	}
	group, member := benefitMember(f)
	for _, batch := range []bool{false, true} {
		orderID, _ := benefitOrder(f)
		detail := benefitDetail(f, orderID)
		body := fmt.Sprintf(`{"kind":"discount","memberId":%q,"version":%q,"credentialVerified":true,"groupVersion":%q,"all":true}`, member, detail.Order.Version, group.Version)
		w := f.call(f.api.handlers.Benefits.Apply, "POST", body, map[string]string{"id": orderID}, "benefit-"+orderID)
		f.expect(w, 200)
		if err := json.Unmarshal(w.Body.Bytes(), &detail); err != nil || detail.RemainingAmount != "48.00" || len(detail.Benefits) != 1 {
			t.Fatalf("benefit response: %s (%v)", w.Body.String(), err)
		}
		assertShift := func(expected string, pending bool) {
			t.Helper()
			var saved string
			var waiting bool
			err := f.pool.QueryRow(ctx, `SELECT COALESCE(cash_shift_id::text,''), cash_shift_pending FROM order_benefits WHERE id=$1`, detail.Benefits[0].ID).Scan(&saved, &waiting)
			if err != nil || saved != expected || waiting != pending {
				t.Fatalf("benefit shift=%q pending=%v: %v", saved, waiting, err)
			}
		}
		assertShift("", true)
		withoutShift := fmt.Sprintf(`{"orderId":%q,"method":"cash","amount":48}`, orderID)
		w = f.call(f.api.createPayment, "POST", withoutShift, nil, "missing-shift-"+orderID)
		f.expect(w, 409)
		if !strings.Contains(w.Body.String(), "cash_shift_selection_required") {
			t.Fatal(w.Body.String())
		}
		assertShift("", true)
		if batch {
			payment := fmt.Sprintf(`{"orderId":%q,"shiftId":%q,"payments":[{"method":"cash","amount":20},{"method":"card","amount":28}]}`, orderID, shiftID)
			f.expect(f.call(f.api.createPaymentBatch, "POST", payment, nil, "batch-"+orderID), 201)
		} else {
			payment := fmt.Sprintf(`{"orderId":%q,"shiftId":%q,"method":"cash","amount":48}`, orderID, shiftID)
			f.expect(f.call(f.api.createPayment, "POST", payment, nil, "payment-"+orderID), 201)
		}
		assertShift(shiftID, false)
	}
}

func TestBenefitsCheckoutConfirmsBenefitAndPaymentTogether(t *testing.T) {
	f := benefitFixture(t)
	ctx := context.Background()
	group, member := benefitMember(f)
	orderID, itemID := benefitOrder(f)
	detail := benefitDetail(f, orderID)
	benefit := fmt.Sprintf(`{"kind":"discount","memberId":%q,"version":%q,"groupVersion":%q,"credentialVerified":true,"all":true}`, member, detail.Order.Version, group.Version)
	preview := f.call(f.api.handlers.Benefits.Preview, "POST", benefit, map[string]string{"id": orderID}, "")
	f.expect(preview, 200)
	var estimate billing.BenefitPreview
	if err := json.Unmarshal(preview.Body.Bytes(), &estimate); err != nil {
		t.Fatalf("checkout estimate: %s (%v)", preview.Body.String(), err)
	}
	if estimate.Total != "48.00" || estimate.ItemPaymentIssue != "" || len(estimate.PayableItems) != 1 {
		t.Fatalf("checkout estimate should allow itemized payment: %s", preview.Body.String())
	}
	if item := estimate.PayableItems[0]; item.OrderItemID != itemID || item.RemainingQty != "2.00" || len(item.Segments) != 1 || item.Segments[0].Amount != "48.00" {
		t.Fatalf("unexpected payable item in checkout estimate: %+v", item)
	}
	assertCounts := func(wantBenefits, wantPayments int) {
		t.Helper()
		var benefits, payments int
		err := f.pool.QueryRow(ctx, `SELECT (SELECT count(*) FROM order_benefits WHERE order_id=$1), (SELECT count(*) FROM payments WHERE order_id=$1)`, orderID).Scan(&benefits, &payments)
		if err != nil || benefits != wantBenefits || payments != wantPayments {
			t.Fatalf("order effects: %d benefits, %d payments (%v)", benefits, payments, err)
		}
	}
	assertCounts(0, 0)
	benefit = strings.TrimSuffix(benefit, "}") + `,"expectedTotal":"48.00"}`
	checkout := f.api.handlers.Payments.CreatePaymentWithBenefit
	badPayment := fmt.Sprintf(`{"orderId":%q,"method":"cash","amount":60,"benefit":%s}`, orderID, benefit)
	f.expect(f.call(checkout, "POST", badPayment, nil, "declined-checkout"), 409)
	assertCounts(0, 0)
	if actual := benefitDetail(f, orderID); actual.Order.Total != "60.00" {
		t.Fatalf("failed checkout changed the order: %s", actual.Order.Total)
	}
	goodPayment := fmt.Sprintf(`{"orderId":%q,"method":"cash","amount":24,"items":[{"orderItemId":%q,"qty":"1"}],"benefit":%s}`, orderID, itemID, benefit)
	first := f.call(checkout, "POST", goodPayment, nil, "confirmed-checkout")
	f.expect(first, 201)
	replay := f.call(checkout, "POST", goodPayment, nil, "confirmed-checkout")
	f.expect(replay, 201)
	if replay.Body.String() != first.Body.String() {
		t.Fatal("checkout replay changed the result")
	}
	assertCounts(1, 1)
	if actual := benefitDetail(f, orderID); actual.RemainingAmount != "24.00" || len(actual.Benefits) != 1 {
		t.Fatalf("wrong balance after checkout: %s", actual.RemainingAmount)
	}
}

func TestBenefitsCheckoutClosesFullyCoveredOrderWithoutPayment(t *testing.T) {
	f := benefitFixture(t)
	orderID, _ := benefitOrder(f)
	detail := benefitDetail(f, orderID)
	body := fmt.Sprintf(`{"orderId":%q,"method":"","amount":0,"benefit":{"kind":"courtesy","version":%q,"reasonId":"management","all":true,"expectedTotal":"0.00"}}`, orderID, detail.Order.Version)
	w := f.call(f.api.handlers.Payments.CreatePaymentWithBenefit, "POST", body, nil, "checkout-full-benefit")
	f.expect(w, 201)
	var result billing.PaymentWithBenefitResult
	if err := json.Unmarshal(w.Body.Bytes(), &result); err != nil || result.Payment != nil || result.Account == nil || result.Account.Order.CourtesyClosedAt == "" || len(result.Account.Payments) != 0 || len(result.Account.Benefits) != 1 {
		t.Fatalf("full benefit checkout: %s (%v)", w.Body.String(), err)
	}
}
