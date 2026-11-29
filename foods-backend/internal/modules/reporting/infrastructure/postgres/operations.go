package postgres

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/modules/reporting/application"
)

func (r *Repository) OperationalMetrics(ctx context.Context) ([]application.OperationalMetric, error) {
	rows, err := r.pool.Query(ctx, `
 WITH notices AS (
 SELECT 'customer'::text queue,n.created_at,n.attempts FROM customer_notices n JOIN orders o ON o.id=n.order_id AND o.organization_id=n.organization_id AND o.location_id=n.location_id WHERE n.status='pending' AND o.status<>'cancelado'
 UNION ALL SELECT 'delivery',m.created_at,m.attempts FROM delivery_partner_messages m
 JOIN delivery_dispatch_offers f ON f.id=m.offer_id AND f.organization_id=m.organization_id AND f.location_id=m.location_id
 JOIN delivery_dispatches d ON d.id=m.dispatch_id AND d.organization_id=m.organization_id AND d.location_id=m.location_id
 JOIN delivery_partners p ON p.id=f.partner_id
 JOIN orders o ON o.id=d.order_id AND o.organization_id=d.organization_id AND o.location_id=d.location_id
 JOIN locations l ON l.id=m.location_id AND l.organization_id=m.organization_id
 WHERE m.status='pending' AND CASE m.kind
 WHEN 'offer' THEN f.status='pending' AND f.round=d.round AND d.status='searching' AND p.active
 AND EXISTS(SELECT 1 FROM organization_fiscal_profiles fp WHERE fp.id=l.fiscal_profile_id AND fp.organization_id=l.organization_id AND fp.country_code='PE')
 AND o.paid_amount=0 AND o.completed_at IS NULL AND o.status IN ('confirmado','preparando','listo')
 WHEN 'ready' THEN f.status='accepted' AND f.round=d.round AND d.accepted_partner_id=f.partner_id AND d.status='accepted' AND o.status='listo'
 ELSE true END
 ), queues AS (SELECT unnest(ARRAY['customer','delivery']) queue), totals AS (
 SELECT q.queue,count(n.queue) FILTER(WHERE n.attempts<5 AND n.created_at>now()-interval '2 hours') pending,
 count(n.queue) FILTER(WHERE n.attempts>=5 OR n.created_at<=now()-interval '2 hours') dead,
 COALESCE(EXTRACT(epoch FROM now()-min(n.created_at) FILTER(WHERE n.attempts<5 AND n.created_at>now()-interval '2 hours')),0) age
 FROM queues q LEFT JOIN notices n USING(queue) GROUP BY q.queue
 ), fiscal AS (
 SELECT count(*) FILTER(WHERE attempts<max_attempts) pending,count(*) FILTER(WHERE attempts>=max_attempts) dead,
 COALESCE(EXTRACT(epoch FROM now()-min(created_at) FILTER(WHERE attempts<max_attempts)),0) age
 FROM fiscal_documents WHERE status IN ('PENDING','SENDING','ERROR')
 )
 SELECT 'fudia_outbox_pending_count',queue,pending::float8 FROM totals
 UNION ALL SELECT 'fudia_outbox_dead_count',queue,dead::float8 FROM totals
 UNION ALL SELECT 'fudia_outbox_oldest_age_seconds',queue,age::float8 FROM totals
 UNION ALL SELECT 'fudia_outbox_pending_count','fiscal',pending::float8 FROM fiscal
 UNION ALL SELECT 'fudia_outbox_dead_count','fiscal',dead::float8 FROM fiscal
 UNION ALL SELECT 'fudia_outbox_oldest_age_seconds','fiscal',age::float8 FROM fiscal
 UNION ALL SELECT 'fudia_pay_unassociated_count','',count(*)::float8 FROM pay_notifications
 WHERE status='detected' AND created_at<now()-interval '15 minutes'
 UNION ALL SELECT 'fudia_delivery_stalled_count','',count(*)::float8 FROM delivery_dispatches
 WHERE status IN ('searching','accepted') AND updated_at<now()-interval '10 minutes'`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []application.OperationalMetric{}
	for rows.Next() {
		var m application.OperationalMetric
		if err = rows.Scan(&m.Name, &m.Queue, &m.Value); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}

// Each branch is bounded and preserves the organization/location of its source.
// The result is a review queue, never permission to create another payment.
func (r *Repository) ReconciliationCandidates(ctx context.Context) ([]application.ReconciliationItem, error) {
	rows, err := r.pool.Query(ctx, `
 (SELECT 'pay_unassociated' kind,id::text,organization_id::text,location_id::text FROM pay_notifications
 WHERE status='detected' AND created_at<now()-interval '15 minutes' ORDER BY created_at,id LIMIT 50)
 UNION ALL
 (SELECT 'customer_notice_exhausted',id::text,organization_id::text,location_id::text FROM customer_notices
 WHERE status='pending' AND (attempts>=5 OR created_at<=now()-interval '2 hours') ORDER BY created_at,id LIMIT 50)
 UNION ALL
 (SELECT 'delivery_message_exhausted',id::text,organization_id::text,location_id::text FROM delivery_partner_messages
 WHERE status='pending' AND (attempts>=5 OR created_at<=now()-interval '2 hours') ORDER BY created_at,id LIMIT 50)
 UNION ALL
 (SELECT 'fiscal_pending',id::text,organization_id::text,location_id::text FROM fiscal_documents
 WHERE status IN ('PENDING','SENDING','ERROR') AND created_at<now()-interval '5 minutes' ORDER BY created_at,id LIMIT 50)
 UNION ALL
 (SELECT 'delivery_stalled',id::text,organization_id::text,location_id::text FROM delivery_dispatches
 WHERE status IN ('searching','accepted') AND updated_at<now()-interval '10 minutes' ORDER BY updated_at,id LIMIT 50)`)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	out := []application.ReconciliationItem{}
	for rows.Next() {
		var m application.ReconciliationItem
		if err = rows.Scan(&m.Kind, &m.ID, &m.OrganizationID, &m.LocationID); err != nil {
			return nil, err
		}
		out = append(out, m)
	}
	return out, rows.Err()
}
