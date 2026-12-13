package httpapi

import (
	"bytes"
	"context"
	"encoding/json"
	"fmt"
	"net/http"
	"reflect"
	"testing"
)

// Exercise the real HTTP handlers, use cases and PostgreSQL repositories. A
// write response must be interchangeable with GET detail, including preparation
// and payments, so clients can use it without another read or a Firestore DTO.
func TestOrderWritesReturnCompleteDetail(t *testing.T) {
	for _, scenario := range []string{"edit", "send", "deliver", "cancel"} {
		t.Run(scenario, func(t *testing.T) {
			f := newItemPaymentFixture(t, false)
			ctx := context.Background()
			var productID string
			if err := f.pool.QueryRow(ctx, `INSERT INTO products(organization_id,sku,name,price,product_type,quantity_control,service_destination)
				VALUES($1,'response-product','Lomo saltado',10,'prepared','none','kitchen') RETURNING id`, f.s.OrganizationID).Scan(&productID); err != nil {
				t.Fatal(err)
			}
			initialSend := scenario == "deliver" || scenario == "cancel"
			created := f.call(f.api.createOrder, "POST", fmt.Sprintf(`{"channel":"mostrador","customerName":"Rosa","sendToKitchen":%t,"items":[{"productId":%q,"qty":1,"note":"Sin ají"}]}`, initialSend, productID), nil, "create-response-order")
			f.expect(created, 201)
			var initial order
			if err := json.Unmarshal(created.Body.Bytes(), &initial); err != nil {
				t.Fatal(err)
			}
			path := map[string]string{"id": initial.ID}
			var handler http.HandlerFunc
			method, body, expectedStatus, expectedTotal := "PATCH", "", "", "10.00"
			switch scenario {
			case "edit":
				handler = f.api.updateOrder
				body = fmt.Sprintf(`{"expectedVersion":%q,"customerName":"Rosa","items":[{"productId":%q,"qty":2,"note":"Sin ají"}]}`, initial.Version, productID)
				expectedStatus, expectedTotal = "nuevo", "20.00"
			case "send":
				handler, method, expectedStatus = f.api.sendOrder, "POST", "confirmado"
			case "deliver":
				f.expect(f.call(f.api.updateKitchenTicketStatus, "PATCH", `{"status":"preparando"}`, path, ""), 204)
				f.expect(f.call(f.api.updateKitchenTicketStatus, "PATCH", `{"status":"listo"}`, path, ""), 204)
				f.expect(f.call(f.api.createPayment, "POST", fmt.Sprintf(`{"orderId":%q,"method":"card","amount":10,"reference":"356723701"}`, initial.ID), nil, "response-payment"), 201)
				handler, body, expectedStatus = f.api.updateOrderStatus, `{"status":"entregado"}`, "entregado"
			case "cancel":
				handler, body, expectedStatus = f.api.updateOrderStatus, `{"status":"cancelado"}`, "cancelado"
			}
			written := f.call(handler, method, body, path, "complete-response")
			f.expect(written, 200)
			var result order
			if err := json.Unmarshal(written.Body.Bytes(), &result); err != nil {
				t.Fatal(err)
			}
			if result.Status != expectedStatus || result.Total != expectedTotal || len(result.Items) != 1 || len(result.ServiceItems) != 1 || result.Version == "" || result.ItemCount == 0 || result.PaidAmount == "" || result.RemainingAmount == "" || result.PaymentStatus == "" {
				t.Fatalf("write omitted detail fields: %s", written.Body.String())
			}
			if scenario == "deliver" && (result.PaidAmount != "10.00" || result.RemainingAmount != "0.00" || len(result.PaymentReferences) != 1 || result.PaymentReferences[0].Reference != "356723701" || result.ServiceItems[0].Status != "entregado") {
				t.Fatalf("write omitted payment or preparation details: %s", written.Body.String())
			}
			if scenario == "send" && result.ServiceItems[0].Status != "confirmado" {
				t.Fatalf("send returned old preparation: %s", written.Body.String())
			}
			// This GET is only the test oracle; the client uses the write response.
			detail := f.call(f.api.getOrder, "GET", "", path, "")
			f.expect(detail, 200)
			var want order
			if err := json.Unmarshal(detail.Body.Bytes(), &want); err != nil {
				t.Fatal(err)
			}
			if !reflect.DeepEqual(result, want) {
				t.Fatalf("write differs from canonical detail:\nwrite=%s\ndetail=%s", written.Body.String(), detail.Body.String())
			}
			// A retry must return the same committed snapshot, even after a later
			// external change, rather than reread or repeat the business operation.
			if _, err := f.pool.Exec(ctx, `UPDATE orders SET notes='Cambio posterior' WHERE id=$1`, initial.ID); err != nil {
				t.Fatal(err)
			}
			replay := f.call(handler, method, body, path, "complete-response")
			f.expect(replay, 200)
			if !bytes.Equal(written.Body.Bytes(), replay.Body.Bytes()) {
				t.Fatalf("retry changed the confirmed response:\nfirst=%s\nretry=%s", written.Body.String(), replay.Body.String())
			}
		})
	}
}
