package maintenance

import (
	"context"
	"encoding/json"
	"regexp"
	"strings"

	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

const (
	KindCustomerNotice  = "customer_notice"
	KindDeliveryMessage = "delivery_message"
	KindMailing         = "mailing"

	DefaultRequeueLimit = 20
	MaxRequeueLimit     = 50
)

var (
	operatorPattern = regexp.MustCompile(`^[a-z0-9][a-z0-9._-]{1,63}$`)
	ticketPattern   = regexp.MustCompile(`^[A-Za-z0-9._#:-]{0,64}$`)
	uuidPattern     = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)
)

// RequeueRequest selects exhausted outbox items to put back in their queue.
// DryRun defaults to true: without an explicit false nothing changes.
type RequeueRequest struct {
	Kind     string   `json:"kind"`
	IDs      []string `json:"ids"`
	Limit    int      `json:"limit"`
	DryRun   *bool    `json:"dryRun"`
	Operator string   `json:"operator"`
	Ticket   string   `json:"ticket"`
}

// RequeueItem is a technical reference without personal data.
type RequeueItem struct {
	ID               string `json:"id"`
	OrganizationID   string `json:"organizationId,omitempty"`
	LocationID       string `json:"locationId,omitempty"`
	PreviousAttempts int    `json:"previousAttempts"`
}

type RequeueResult struct {
	DryRun   bool          `json:"dryRun"`
	Kind     string        `json:"kind"`
	Items    []RequeueItem `json:"items"`
	Requeued int           `json:"requeued"`
	RepairID string        `json:"repairId,omitempty"`
}

// Repairs performs explicit operator repairs over the outboxes.
type Repairs struct{ pool *pgxpool.Pool }

func NewRepairs(pool *pgxpool.Pool) *Repairs { return &Repairs{pool: pool} }

func invalid(code, message string) error { return apperror.New(apperror.Invalid, code, message) }

// The candidate queries only return items the normal workers gave up on and
// can still deliver: notices that spent their five claims inside the two-hour
// usefulness window (expired ones are not resent: the customer may no longer
// need them), of orders not cancelled, without a live lease; mail marked dead.
var requeueSelect = map[string]string{
	KindCustomerNotice: `
		SELECT n.id::text,n.organization_id::text,n.location_id::text,n.attempts
		FROM customer_notices n
		JOIN orders o ON o.id=n.order_id AND o.organization_id=n.organization_id
		WHERE n.status='pending' AND n.attempts>=5 AND n.created_at>now()-interval '2 hours'
		  AND (n.claimed_until IS NULL OR n.claimed_until<now()) AND o.status<>'cancelado'
		  AND (cardinality($1::uuid[])=0 OR n.id=ANY($1::uuid[]))
		ORDER BY n.created_at,n.id LIMIT $2
		FOR UPDATE OF n SKIP LOCKED`,
	KindDeliveryMessage: `
		SELECT m.id::text,m.organization_id::text,m.location_id::text,m.attempts
		FROM delivery_partner_messages m
		WHERE m.status='pending' AND m.attempts>=5 AND m.created_at>now()-interval '2 hours'
		  AND (m.claimed_until IS NULL OR m.claimed_until<now())
		  AND (cardinality($1::uuid[])=0 OR m.id=ANY($1::uuid[]))
		ORDER BY m.created_at,m.id LIMIT $2
		FOR UPDATE OF m SKIP LOCKED`,
	KindMailing: `
		SELECT m.id::text,'','',m.attempts
		FROM mailing_messages m
		WHERE m.status='dead'
		  AND (cardinality($1::uuid[])=0 OR m.id=ANY($1::uuid[]))
		ORDER BY m.created_at,m.id LIMIT $2
		FOR UPDATE OF m SKIP LOCKED`,
}

// The reset gives a fresh attempt budget; the previous count stays in the
// audit row. Delivery and notice workers re-check eligibility on claim.
var requeueUpdate = map[string]string{
	KindCustomerNotice:  `UPDATE customer_notices SET attempts=0,next_attempt_at=now(),claimed_until=NULL WHERE id=ANY($1::uuid[]) AND status='pending'`,
	KindDeliveryMessage: `UPDATE delivery_partner_messages SET attempts=0,next_attempt_at=now(),claimed_until=NULL WHERE id=ANY($1::uuid[]) AND status='pending'`,
	KindMailing:         `UPDATE mailing_messages SET status='pending',attempts=0,next_attempt_at=now(),claimed_until=NULL,processing_token=NULL WHERE id=ANY($1::uuid[]) AND status='dead'`,
}

// Requeue previews (dryRun, the default) or applies a bounded requeue. An
// applied requeue and its audit row commit together; a preview writes nothing.
// Fiscal documents are excluded on purpose: they are retried through their
// existing document retry, which keeps the same series and number.
func (r *Repairs) Requeue(ctx context.Context, in RequeueRequest) (RequeueResult, error) {
	in.Kind = strings.TrimSpace(in.Kind)
	if in.Kind == "fiscal_document" || in.Kind == "fiscal" {
		return RequeueResult{}, invalid("fiscal_requires_document_retry", "Los comprobantes se reintentan con su acción de reintento existente; nunca se crea otro correlativo.")
	}
	if _, ok := requeueSelect[in.Kind]; !ok {
		return RequeueResult{}, invalid("invalid_requeue_kind", "Indica customer_notice, delivery_message o mailing.")
	}
	dryRun := in.DryRun == nil || *in.DryRun
	limit := in.Limit
	if limit == 0 {
		limit = DefaultRequeueLimit
	}
	if limit < 1 || limit > MaxRequeueLimit || len(in.IDs) > MaxRequeueLimit {
		return RequeueResult{}, invalid("invalid_requeue_limit", "El lote admite entre 1 y 50 elementos.")
	}
	ids := make([]string, 0, len(in.IDs))
	for _, id := range in.IDs {
		id = strings.TrimSpace(id)
		if !uuidPattern.MatchString(id) {
			return RequeueResult{}, invalid("invalid_requeue_id", "Cada referencia debe ser un identificador técnico válido.")
		}
		ids = append(ids, id)
	}
	in.Operator = strings.ToLower(strings.TrimSpace(in.Operator))
	in.Ticket = strings.TrimSpace(in.Ticket)
	if !dryRun && !operatorPattern.MatchString(in.Operator) {
		return RequeueResult{}, invalid("operator_required", "Indica una etiqueta de operador (minúsculas, números, punto, guion; sin correo).")
	}
	if in.Operator != "" && !operatorPattern.MatchString(in.Operator) {
		return RequeueResult{}, invalid("operator_required", "Indica una etiqueta de operador (minúsculas, números, punto, guion; sin correo).")
	}
	if !ticketPattern.MatchString(in.Ticket) {
		return RequeueResult{}, invalid("invalid_ticket", "El ticket es una referencia corta sin espacios.")
	}

	tx, err := r.pool.BeginTx(ctx, pgx.TxOptions{})
	if err != nil {
		return RequeueResult{}, err
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, requeueSelect[in.Kind], ids, limit)
	if err != nil {
		return RequeueResult{}, err
	}
	result := RequeueResult{DryRun: dryRun, Kind: in.Kind, Items: []RequeueItem{}}
	selected := []string{}
	for rows.Next() {
		var item RequeueItem
		if err = rows.Scan(&item.ID, &item.OrganizationID, &item.LocationID, &item.PreviousAttempts); err != nil {
			rows.Close()
			return RequeueResult{}, err
		}
		result.Items = append(result.Items, item)
		selected = append(selected, item.ID)
	}
	rows.Close()
	if err = rows.Err(); err != nil {
		return RequeueResult{}, err
	}
	if dryRun || len(selected) == 0 {
		return result, nil
	}
	tag, err := tx.Exec(ctx, requeueUpdate[in.Kind], selected)
	if err != nil {
		return RequeueResult{}, err
	}
	result.Requeued = int(tag.RowsAffected())
	audit, err := json.Marshal(result.Items)
	if err != nil {
		return RequeueResult{}, err
	}
	if err = tx.QueryRow(ctx, `
		INSERT INTO operation_repairs(action,kind,operator,ticket,affected,items)
		VALUES('requeue',$1,$2,$3,$4,$5::jsonb) RETURNING id::text`,
		in.Kind, in.Operator, in.Ticket, result.Requeued, string(audit)).Scan(&result.RepairID); err != nil {
		return RequeueResult{}, err
	}
	if err = tx.Commit(ctx); err != nil {
		return RequeueResult{}, err
	}
	return result, nil
}
