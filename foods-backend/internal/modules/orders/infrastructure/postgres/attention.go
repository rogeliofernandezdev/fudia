package postgres

// No date window: yesterday's unfinished work still needs attention. This scope
// also serves counts/options without calculating preparation times unnecessarily.
const attentionCandidatesSQL = `WITH attention_candidates AS MATERIALIZED (
 SELECT * FROM orders
 WHERE organization_id=$1 AND location_id=$2 AND completed_at IS NULL
   AND status IN ('nuevo','confirmado','preparando','listo')
) `

// Aggregate the scoped work before pagination, never query preparation per row.
// PreparingSince + the product's configured minutes is the same deadline used by
// Kitchen. Unknown durations never invent an overdue threshold. Payments/edits to
// orders.updated_at cannot reset a service item's preparation or ready clock.
const attentionOrdersSQL = attentionCandidatesSQL + `, attention_service AS (
 SELECT si.order_id,
   min(si.created_at) FILTER (WHERE si.status IN ('nuevo','confirmado','preparando')) AS waiting_since,
   max(si.updated_at) FILTER (WHERE si.status='listo') AS ready_since,
   min(si.preparing_started_at + make_interval(mins=>p.prep_minutes))
     FILTER (WHERE si.status='preparando' AND si.preparing_started_at IS NOT NULL AND p.prep_minutes>0) AS due_at
 FROM attention_candidates o
 JOIN order_service_items si ON si.order_id=o.id AND si.organization_id=o.organization_id
 LEFT JOIN products p ON p.id=si.product_id AND p.organization_id=si.organization_id
 GROUP BY si.order_id
), attention_rounds AS (
 SELECT kr.order_id,
   min(kr.created_at) FILTER (WHERE kr.status IN ('confirmado','preparando')) AS waiting_since,
   max(kr.updated_at) FILTER (WHERE kr.status='listo') AS ready_since
 FROM attention_candidates o
 JOIN order_kitchen_rounds kr ON kr.order_id=o.id AND kr.organization_id=o.organization_id AND kr.location_id=o.location_id
 LEFT JOIN attention_service service ON service.order_id=o.id
 WHERE service.order_id IS NULL
 GROUP BY kr.order_id
), attention_orders AS (
 SELECT o.*,
   CASE WHEN service.due_at<now() THEN 0 WHEN o.status='listo' THEN 1 WHEN o.status='nuevo' THEN 2 ELSE 3 END AS attention_priority,
   CASE WHEN service.due_at<now() THEN 'overdue' WHEN o.status='listo' THEN 'ready' WHEN o.status='nuevo' THEN 'new' ELSE 'preparation' END AS attention_reason,
   CASE WHEN service.due_at<now() THEN service.due_at
     WHEN o.status='listo' THEN COALESCE(service.ready_since,rounds.ready_since,o.created_at)
     ELSE COALESCE(service.waiting_since,rounds.waiting_since,o.created_at) END AS attention_since
 FROM attention_candidates o
 LEFT JOIN attention_service service ON service.order_id=o.id
 LEFT JOIN attention_rounds rounds ON rounds.order_id=o.id
) `

const attentionOrderSQL = `attention_priority, attention_since, created_at, id`
