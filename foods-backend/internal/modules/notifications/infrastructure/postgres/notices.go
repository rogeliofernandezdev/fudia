package postgres

import (
	"context"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/notifications/application"
	"github.com/foods-platform/foods-backend/internal/modules/notifications/domain"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type scope = requestscope.Scope

type Notices struct{ pool *pgxpool.Pool }

func New(pool *pgxpool.Pool) *Notices { return &Notices{pool} }
func (r *Notices) db(ctx context.Context) database.Executor {
	return database.ExecutorFor(ctx, r.pool)
}

var _ application.Repository = (*Notices)(nil)

// visible filtra los avisos del local de las últimas 24 horas dirigidos a las audiencias del usuario
// (y, si el aviso tiene destinatario puntual, únicamente a ese usuario).
const visible = `n.organization_id=$1 AND n.location_id=$2 AND n.audience=ANY($3::text[]) AND (n.target_user_id IS NULL OR n.target_user_id=$4) AND n.created_at>now()-interval '24 hours'`

// pending excluye de la campana los avisos cuyo pedido ya se atendió:
//   - comanda lista: el pedido ya va en camino o se entregó;
//   - cuenta pedida: el pedido ya se completó (pagado);
//   - pedido nuevo (QR de mesa o mostrador, delivery, recojo): la cocina ya marcó
//     lista esa comanda (hay un aviso «listo» posterior del mismo pedido), el pedido
//     ya se entregó o se completó;
//   - cuenta anterior sin cerrar: se cobró (completada) o el personal agregó productos;
//   - ninguna central aceptó el delivery: se reintentó, se pasó a delivery propio, se entregó o se completó;
//   - el motorizado no llega a recoger: ya lo recogió, se entregó, se completó o la central lo liberó;
//   - cualquier pedido cancelado.
//
// Los avisos sin pedido siguen visibles sus 24 horas; un llamado al mozo sale de
// pendientes al resolverse o marcarse atendido. Marcar como leído no usa este filtro,
// para que un aviso atendido mientras se abría no falle.
const pending = visible + ` AND NOT (
	n.kind='assistance_requested' AND n.dedupe_key LIKE 'handoff:%' AND EXISTS (
		SELECT 1 FROM concierge_handoffs h
		WHERE h.organization_id=n.organization_id AND h.location_id=n.location_id
		  AND 'handoff:'||h.id::text=n.dedupe_key AND h.status='resolved'
	)
) AND NOT (
	n.kind='delivery_order' AND n.dedupe_key LIKE 'external-order:%' AND NOT EXISTS (
		SELECT 1 FROM delivery_external_orders e
		WHERE e.organization_id=n.organization_id AND e.location_id=n.location_id
		  AND 'external-order:'||e.id::text=n.dedupe_key AND e.status='received'
	)
) AND NOT EXISTS (
	SELECT 1 FROM orders o
	WHERE o.id=n.order_id AND o.organization_id=n.organization_id
	  AND (o.status='cancelado' OR CASE
	    WHEN n.kind='order_ready' THEN o.status IN ('en_camino','entregado')
	    WHEN n.kind='bill_requested' THEN o.completed_at IS NOT NULL
	    WHEN n.kind='delivery_unassigned' THEN o.completed_at IS NOT NULL OR o.status IN ('en_camino','entregado') OR NOT EXISTS (
	      SELECT 1 FROM delivery_dispatches d
	      WHERE d.organization_id=n.organization_id AND d.order_id=n.order_id AND d.status='unassigned')
	    WHEN n.kind='delivery_pickup_delayed' THEN o.completed_at IS NOT NULL OR o.status IN ('en_camino','entregado') OR NOT EXISTS (
	      SELECT 1 FROM delivery_dispatches d
	      WHERE d.organization_id=n.organization_id AND d.order_id=n.order_id AND d.status='accepted')
	    WHEN n.kind='stale_account' THEN o.completed_at IS NOT NULL OR EXISTS (
	      SELECT 1 FROM order_kitchen_rounds k
	      WHERE k.organization_id=n.organization_id AND k.location_id=n.location_id AND k.order_id=n.order_id AND k.created_at>=n.created_at)
	    WHEN n.kind IN ('table_order','counter_order','delivery_order','pickup_order') THEN o.completed_at IS NOT NULL OR (o.status='entregado' AND NOT EXISTS (
	      SELECT 1 FROM order_service_items si
	      WHERE si.organization_id=n.organization_id AND si.order_id=n.order_id AND si.status='nuevo')) OR EXISTS (
	      SELECT 1 FROM staff_notices ready
	      WHERE ready.organization_id=n.organization_id AND ready.order_id=n.order_id
	        AND ready.kind='order_ready' AND ready.created_at>=n.created_at AND ready.id<>n.id)
	    ELSE false END))`

func (r *Notices) Insert(ctx context.Context, s scope, in domain.Input) error {
	// Si el usuario objetivo ya no está activo o no atiende salón en este local,
	// target_user_id queda NULL y el aviso vuelve a toda la audiencia para no perderse.
	_, err := r.db(ctx).Exec(ctx, `
		INSERT INTO staff_notices(organization_id,location_id,kind,audience,title,detail,order_id,table_id,dedupe_key,target_user_id)
		VALUES (
			$1,$2,$3,$4,$5,$6,NULLIF($7,'')::uuid,NULLIF($8,'')::uuid,NULLIF($9,''),
			(SELECT u.id FROM users u
			 WHERE u.id=NULLIF($10,'')::uuid AND u.organization_id=$1 AND u.active
			   AND EXISTS (
			     SELECT 1 FROM user_roles ur
			     JOIN roles ro ON ro.id=ur.role_id AND ro.organization_id=u.organization_id
			     WHERE ur.user_id=u.id
			       AND (ur.location_id IS NULL OR ur.location_id=$2)
			       AND 'tables.read'=ANY(ro.permissions)
			   ))
		)
		ON CONFLICT (organization_id,dedupe_key) WHERE dedupe_key IS NOT NULL DO NOTHING`,
		s.OrganizationID, s.LocationID, in.Kind, in.Audience, in.Title, in.Detail, in.OrderID, in.TableID, in.DedupeKey, in.TargetUserID)
	return err
}

// payNotification resuelve el pago de Fudia Pay de un aviso pay_detected por su
// clave de deduplicación («pay-detected:<evento>:<proveedor>»; el proveedor se
// escribió con mayúscula o minúscula según la versión). Los avisos visibles son
// de las últimas 24 horas y su pago se registró antes que el aviso, por lo que
// la ventana de 25 horas acota la búsqueda al índice reciente del local.
const payNotification = `CASE WHEN n.kind='pay_detected' THEN COALESCE((
	SELECT p.id::text FROM pay_notifications p
	WHERE p.organization_id=n.organization_id AND p.location_id=n.location_id
	  AND p.created_at>now()-interval '25 hours'
	  AND lower(n.dedupe_key)=lower(left('pay-detected:'||p.event_key||':'||p.provider,200))
	ORDER BY p.created_at DESC LIMIT 1),'') ELSE '' END`

const noticeOrderID = `CASE
	WHEN n.order_id IS NOT NULL THEN n.order_id::text
	WHEN n.kind='delivery_order' AND n.dedupe_key LIKE 'external-order:%' THEN COALESCE((
		SELECT COALESCE(e.order_id, e.id)::text FROM delivery_external_orders e
		WHERE e.organization_id=n.organization_id AND e.location_id=n.location_id
		  AND 'external-order:'||e.id::text=n.dedupe_key
		LIMIT 1),'')
	ELSE '' END`

// Feed lee el contador de no leídos y los avisos en una sola ida y vuelta: la
// campana se refresca cada 15 s en cada sesión abierta.
func (r *Notices) Feed(ctx context.Context, s scope, audiences []string, limit int) (domain.Feed, error) {
	out := domain.Feed{Items: []domain.Notice{}}
	batch := &pgx.Batch{}
	batch.Queue(`
		SELECT count(*) FROM staff_notices n
		WHERE `+pending+` AND NOT EXISTS (SELECT 1 FROM staff_notice_reads nr WHERE nr.notice_id=n.id AND nr.user_id=$4)`,
		s.OrganizationID, s.LocationID, audiences, s.UserID)
	batch.Queue(`
		SELECT n.id::text,n.kind,n.title,n.detail,`+noticeOrderID+`,COALESCE(n.table_id::text,''),`+payNotification+`,n.created_at,
		       EXISTS (SELECT 1 FROM staff_notice_reads nr WHERE nr.notice_id=n.id AND nr.user_id=$4)
		FROM staff_notices n
		WHERE `+pending+`
		ORDER BY n.created_at DESC,n.id DESC
		LIMIT $5`, s.OrganizationID, s.LocationID, audiences, s.UserID, limit)
	results := r.db(ctx).SendBatch(ctx, batch)
	err := readFeed(results, &out)
	if closeErr := results.Close(); err == nil {
		err = closeErr
	}
	return out, err
}

func readFeed(results pgx.BatchResults, out *domain.Feed) error {
	if err := results.QueryRow().Scan(&out.Unread); err != nil {
		return err
	}
	rows, err := results.Query()
	if err != nil {
		return err
	}
	defer rows.Close()
	for rows.Next() {
		var item domain.Notice
		var created time.Time
		if err := rows.Scan(&item.ID, &item.Kind, &item.Title, &item.Detail, &item.OrderID, &item.TableID, &item.PayNotificationID, &created, &item.Read); err != nil {
			return err
		}
		item.CreatedAt = created.UTC().Format(time.RFC3339)
		out.Items = append(out.Items, item)
	}
	return rows.Err()
}

func (r *Notices) MarkRead(ctx context.Context, s scope, id string, audiences []string) error {
	var kind, dedupeKey string
	err := r.db(ctx).QueryRow(ctx, `SELECT n.kind,COALESCE(n.dedupe_key,'') FROM staff_notices n WHERE n.id=$5 AND `+visible,
		s.OrganizationID, s.LocationID, audiences, s.UserID, id).Scan(&kind, &dedupeKey)
	if err == pgx.ErrNoRows {
		return application.ErrNotFound
	}
	if err != nil {
		return err
	}
	if _, err := r.db(ctx).Exec(ctx, `INSERT INTO staff_notice_reads(notice_id,user_id) VALUES ($1,$2) ON CONFLICT DO NOTHING`, id, s.UserID); err != nil {
		return err
	}
	if kind == domain.KindAssistance && dedupeKey != "" {
		_, err = r.db(ctx).Exec(ctx, `
			UPDATE concierge_handoffs
			SET status='resolved',resolved_at=now(),resolved_by=$4
			WHERE organization_id=$1 AND location_id=$2 AND status='pending'
			  AND 'handoff:'||id::text=$3`,
			s.OrganizationID, s.LocationID, dedupeKey, s.UserID)
		return err
	}
	return nil
}

func (r *Notices) MarkAllRead(ctx context.Context, s scope, audiences []string) error {
	if _, err := r.db(ctx).Exec(ctx, `
		INSERT INTO staff_notice_reads(notice_id,user_id)
		SELECT n.id,$4 FROM staff_notices n WHERE `+visible+`
		ON CONFLICT DO NOTHING`, s.OrganizationID, s.LocationID, audiences, s.UserID); err != nil {
		return err
	}
	_, err := r.db(ctx).Exec(ctx, `
		UPDATE concierge_handoffs h
		SET status='resolved',resolved_at=now(),resolved_by=$4
		FROM staff_notices n
		WHERE `+visible+`
		  AND n.kind='assistance_requested'
		  AND n.dedupe_key='handoff:'||h.id::text
		  AND h.organization_id=n.organization_id AND h.location_id=n.location_id
		  AND h.status='pending'`, s.OrganizationID, s.LocationID, audiences, s.UserID)
	return err
}
