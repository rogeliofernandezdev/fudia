package postgres

import (
	"context"
	"encoding/json"
	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
)

const paymentItemProjection = `
 COALESCE((SELECT jsonb_agg(jsonb_build_object('orderItemId',i.order_item_id,'name',i.name,'qty',i.qty::text,'unitPrice',i.unit_price::text,'lineTotal',i.line_total::text) ORDER BY i.order_item_id)
 FROM payment_items i WHERE i.payment_id=p.id AND i.organization_id=p.organization_id AND i.location_id=p.location_id),'[]'::jsonb),
 COALESCE((SELECT jsonb_build_object('id',d.id,'documentType',d.document_type,'label',CASE WHEN d.document_type='invoice' THEN 'Factura' ELSE 'Boleta' END,'number',d.series||'-'||d.number,'status',d.status)
 FROM fiscal_documents d WHERE d.payment_id=p.id AND d.organization_id=p.organization_id AND d.location_id=p.location_id ORDER BY d.created_at DESC,d.id LIMIT 1),'null'::jsonb)`

func decodePaymentItems(item *domain.PaymentView, items, document []byte) error {
	if err := json.Unmarshal(items, &item.Items); err != nil {
		return err
	}
	return json.Unmarshal(document, &item.FiscalDocument)
}
func (r *Payments) SavePaymentItems(ctx context.Context, s scope, paymentID string, items []domain.PaymentItem) error {
	ids, names, qtys, prices, totals := []string{}, []string{}, []string{}, []string{}, []string{}
	for _, item := range items {
		ids = append(ids, item.OrderItemID)
		names = append(names, item.Name)
		qtys = append(qtys, item.Qty)
		prices = append(prices, item.UnitPrice)
		totals = append(totals, item.LineTotal)
	}
	_, err := r.db(ctx).Exec(ctx, `INSERT INTO payment_items(payment_id,order_id,order_item_id,organization_id,location_id,name,qty,unit_price,line_total)
 SELECT p.id,p.order_id,x.item_id::uuid,p.organization_id,p.location_id,x.name,x.qty::numeric,x.price::numeric,x.total::numeric
 FROM payments p CROSS JOIN unnest($4::text[],$5::text[],$6::text[],$7::text[],$8::text[]) AS x(item_id,name,qty,price,total)
 WHERE p.id=$1 AND p.organization_id=$2 AND p.location_id=$3`, paymentID, s.OrganizationID, s.LocationID, ids, names, qtys, prices, totals)
	return err
}
