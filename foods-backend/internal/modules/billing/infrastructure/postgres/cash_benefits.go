package postgres

import (
	"context"
	"encoding/json"

	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
)

// Read with the rest of the report's repeatable-read transaction, never per row.
func (r *Payments) cashBenefits(ctx context.Context, s scope, shiftID string) (*domain.CashBenefitReport, error) {
	var raw []byte
	err := r.db(ctx).QueryRow(ctx, `WITH entries AS MATERIALIZED (
 SELECT b.*,o.code AS order_code,u.full_name AS actor,COALESCE(au.full_name,'') AS authorizer,
  COALESCE(items.known_cost,0) AS known_cost,COALESCE(items.unknown_cost_lines,0) AS unknown_cost_lines,COALESCE(items.lines,'[]'::jsonb) AS lines
 FROM order_benefits b
 JOIN orders o ON o.id=b.order_id AND o.organization_id=b.organization_id AND o.location_id=b.location_id
 JOIN users u ON u.id=b.created_by AND u.organization_id=b.organization_id
 LEFT JOIN users au ON au.id=b.authorized_by AND au.organization_id=b.organization_id
 LEFT JOIN (
  SELECT bi.benefit_id,sum(bi.cost) AS known_cost,count(*) FILTER(WHERE bi.cost IS NULL) AS unknown_cost_lines,
   jsonb_agg(jsonb_build_object('orderItemId',bi.order_item_id,'name',bi.name,'qty',bi.qty::text,'unitPrice',bi.unit_price::text,'amount',bi.amount::text,'cost',bi.cost::text) ORDER BY bi.order_item_id) AS lines
  FROM order_benefit_items bi JOIN order_benefits scoped ON scoped.id=bi.benefit_id AND scoped.organization_id=bi.organization_id
  WHERE scoped.organization_id=$2 AND scoped.location_id=$3 AND scoped.cash_shift_id=$1
  GROUP BY bi.benefit_id
 ) items ON items.benefit_id=b.id
 WHERE b.cash_shift_id=$1 AND b.organization_id=$2 AND b.location_id=$3
 ) SELECT jsonb_build_object(
 'discounts',COALESCE(sum(amount) FILTER(WHERE kind='discount' AND voided_at IS NULL),0)::text,
 'courtesies',COALESCE(sum(amount) FILTER(WHERE kind='courtesy' AND voided_at IS NULL),0)::text,
 'knownCourtesyCost',COALESCE(sum(known_cost) FILTER(WHERE kind='courtesy' AND voided_at IS NULL),0)::text,
 'unknownCostLines',COALESCE(sum(unknown_cost_lines) FILTER(WHERE kind='courtesy' AND voided_at IS NULL),0),
 'entries',COALESCE(jsonb_agg(jsonb_build_object(
 'id',id,'orderCode',order_code,'kind',kind,'groupName',group_name,'beneficiaryName',beneficiary_name,'percentage',percentage::text,
 'amount',amount::text,'knownCost',known_cost::text,'unknownCostLines',unknown_cost_lines,'reason',reason,'notes',notes,
 'createdBy',actor,'authorizedBy',authorizer,'createdAt',created_at,'voided',voided_at IS NOT NULL,'voidReason',void_reason,'lines',lines
 ) ORDER BY created_at,id),'[]'::jsonb)) FROM entries`, shiftID, s.OrganizationID, s.LocationID).Scan(&raw)
	if err != nil {
		return nil, billingError(err)
	}
	var out domain.CashBenefitReport
	if err = json.Unmarshal(raw, &out); err != nil {
		return nil, billingError(err)
	}
	return &out, nil
}
