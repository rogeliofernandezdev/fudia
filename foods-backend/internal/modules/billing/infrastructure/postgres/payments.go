package postgres

import (
	"context"
	"errors"
	"github.com/foods-platform/foods-backend/internal/modules/billing/application"
	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
	ordercontracts "github.com/foods-platform/foods-backend/internal/modules/orders/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgxpool"
)

type scope = requestscope.Scope
type Payments struct{ pool *pgxpool.Pool }

func NewPayments(pool *pgxpool.Pool) *Payments { return &Payments{pool} }
func (r *Payments) db(ctx context.Context) database.Executor {
	return database.ExecutorFor(ctx, r.pool)
}

var _ application.PaymentRepository = (*Payments)(nil)

func (r *Payments) CurrentShift(ctx context.Context, s scope) (string, error) {
	var id string
	err := r.db(ctx).QueryRow(ctx, `
		WITH active_collection_shift AS MATERIALIZED (
		  SELECT cs.id,cs.organization_id,cs.location_id
		  FROM cash_shifts cs
		  WHERE cs.organization_id=$1 AND cs.location_id=$2 AND cs.status='open'
		    AND EXISTS(SELECT 1 FROM cash_shift_users assigned WHERE assigned.shift_id=cs.id
		      AND assigned.organization_id=$1 AND assigned.location_id=$2 AND assigned.user_id=$3 AND assigned.unassigned_at IS NULL)
		  LIMIT 1
		  FOR SHARE OF cs
		)
		SELECT cs.id::text
		FROM active_collection_shift cs
		JOIN cash_shift_users su ON cs.id=su.shift_id
		  AND cs.organization_id=su.organization_id AND cs.location_id=su.location_id
		JOIN users u ON u.id=su.user_id AND u.organization_id=su.organization_id AND u.active
		WHERE su.organization_id=$1
		  AND su.location_id=$2
		  AND su.user_id=$3
		  AND su.unassigned_at IS NULL
		ORDER BY su.assigned_at DESC
		LIMIT 1
		FOR SHARE OF su
	`, s.OrganizationID, s.LocationID, s.UserID).Scan(&id)
	return id, billingError(err)
}
func (r *Payments) ExpectedCash(ctx context.Context, s scope, shiftID string) (float64, error) {
	var expected float64
	err := r.db(ctx).QueryRow(ctx, `
		SELECT (
		  cs.opening_amount
		  + COALESCE((SELECT sum(cm.amount) FROM cash_movements cm WHERE cm.shift_id=cs.id AND cm.organization_id=cs.organization_id AND cm.location_id=cs.location_id AND cm.source_type NOT IN ('cash_tip','tip_payout') AND cm.movement_type='income'),0)
		  - COALESCE((SELECT sum(cm.amount) FROM cash_movements cm WHERE cm.shift_id=cs.id AND cm.organization_id=cs.organization_id AND cm.location_id=cs.location_id AND cm.source_type NOT IN ('cash_tip','tip_payout') AND cm.movement_type='expense'),0)
		)::float8
		FROM cash_shifts cs
		WHERE cs.id=$1 AND cs.organization_id=$2 AND cs.location_id=$3 AND cs.status='open'
	`, shiftID, s.OrganizationID, s.LocationID).Scan(&expected)
	return expected, billingError(err)
}
func (r *Payments) RequireShiftAssignment(ctx context.Context, s scope, shiftID string) error {
	var assigned bool
	err := r.db(ctx).QueryRow(ctx, `
		SELECT EXISTS(
		  SELECT 1
		  FROM cash_shift_users su
		  JOIN cash_shifts cs ON cs.id=su.shift_id
		    AND cs.organization_id=su.organization_id
		    AND cs.location_id=su.location_id
		  WHERE su.organization_id=$1
		    AND su.location_id=$2
		    AND su.shift_id=$3
		    AND su.user_id=$4
		    AND su.unassigned_at IS NULL
		    AND cs.status='open'
		)
	`, s.OrganizationID, s.LocationID, shiftID, s.UserID).Scan(&assigned)
	if err != nil {
		return err
	}
	if !assigned {
		return application.ErrNotFound
	}
	return nil
}
func (r *Payments) OrderPayments(ctx context.Context, s scope, orderID string) ([]domain.PaymentView, error) {
	rows, err := r.db(ctx).Query(ctx, `
		SELECT p.id::text,p.order_id::text,o.code,p.shift_id::text,cr.name,p.method,pm.name,pm.affects_cash,p.amount::text,
		       COALESCE((SELECT sum(pr.amount) FROM payment_refunds pr WHERE pr.payment_id=p.id AND pr.organization_id=p.organization_id AND pr.location_id=p.location_id),0)::text,
		       (p.amount-COALESCE((SELECT sum(pr.amount) FROM payment_refunds pr WHERE pr.payment_id=p.id AND pr.organization_id=p.organization_id AND pr.location_id=p.location_id),0))::text,
		       p.reference,u.full_name,to_char(p.created_at,'YYYY-MM-DD"T"HH24:MI:SSOF') ,`+paymentItemProjection+`
		FROM payments p
		JOIN orders o ON o.id=p.order_id AND o.organization_id=p.organization_id
		JOIN cash_shifts cs ON cs.id=p.shift_id AND cs.organization_id=p.organization_id AND cs.location_id=p.location_id
		JOIN cash_registers cr ON cr.id=cs.cash_register_id AND cr.organization_id=cs.organization_id AND cr.location_id=cs.location_id
		JOIN users u ON u.id=p.created_by AND u.organization_id=p.organization_id
		JOIN payment_methods pm ON pm.organization_id=p.organization_id AND pm.code=p.method
		WHERE p.organization_id=$1 AND p.location_id=$2 AND p.order_id=$3
		ORDER BY p.created_at DESC,p.id DESC
	`, s.OrganizationID, s.LocationID, orderID)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []domain.PaymentView{}
	for rows.Next() {
		var item domain.PaymentView
		var itemData, fiscalData []byte
		if err := rows.Scan(&item.ID, &item.OrderID, &item.OrderCode, &item.ShiftID, &item.CashRegisterName, &item.Method, &item.MethodName, &item.AffectsCash, &item.Amount, &item.RefundedAmount, &item.NetAmount, &item.Reference, &item.CreatedByName, &item.CreatedAt, &itemData, &fiscalData); err != nil {
			return nil, err
		}
		if err := decodePaymentItems(&item, itemData, fiscalData); err != nil {
			return nil, err
		}
		items = append(items, item)
	}
	return items, rows.Err()
}
func (r *Payments) Payment(ctx context.Context, s scope, id string) (domain.PaymentView, error) {
	var item domain.PaymentView
	var itemData, fiscalData []byte
	err := r.db(ctx).QueryRow(ctx, `
		SELECT p.id::text,p.order_id::text,o.code,p.shift_id::text,cr.name,p.method,pm.name,pm.affects_cash,p.amount::text,
		       COALESCE((SELECT sum(pr.amount) FROM payment_refunds pr WHERE pr.payment_id=p.id AND pr.organization_id=p.organization_id AND pr.location_id=p.location_id),0)::text,
		       (p.amount-COALESCE((SELECT sum(pr.amount) FROM payment_refunds pr WHERE pr.payment_id=p.id AND pr.organization_id=p.organization_id AND pr.location_id=p.location_id),0))::text,
		       p.reference,u.full_name,to_char(p.created_at,'YYYY-MM-DD"T"HH24:MI:SSOF') ,`+paymentItemProjection+`
		FROM payments p
		JOIN orders o ON o.id=p.order_id AND o.organization_id=p.organization_id
		JOIN cash_shifts cs ON cs.id=p.shift_id AND cs.organization_id=p.organization_id AND cs.location_id=p.location_id
		JOIN cash_registers cr ON cr.id=cs.cash_register_id AND cr.organization_id=cs.organization_id AND cr.location_id=cs.location_id
		JOIN users u ON u.id=p.created_by AND u.organization_id=p.organization_id
		JOIN payment_methods pm ON pm.organization_id=p.organization_id AND pm.code=p.method
		WHERE p.id=$1 AND p.organization_id=$2 AND p.location_id=$3
	`, id, s.OrganizationID, s.LocationID).Scan(
		&item.ID, &item.OrderID, &item.OrderCode, &item.ShiftID, &item.CashRegisterName, &item.Method, &item.MethodName, &item.AffectsCash, &item.Amount,
		&item.RefundedAmount, &item.NetAmount, &item.Reference, &item.CreatedByName, &item.CreatedAt, &itemData, &fiscalData,
	)
	if err == nil {
		err = decodePaymentItems(&item, itemData, fiscalData)
	}
	return item, billingError(err)
}
func (r *Payments) LockPaymentOrder(ctx context.Context, s scope, in domain.PaymentInput) (string, string, float64, bool, string, bool, error) {
	var orderCode string
	var status string
	var total float64
	var completed bool
	var channel string
	var billClosed bool
	err := r.db(ctx).QueryRow(ctx, `
		SELECT o.code,o.status,o.total::float8,o.completed_at IS NOT NULL,(CASE WHEN o.channel='whatsapp' AND o.table_id IS NOT NULL THEN 'salon' ELSE o.channel END),o.bill_closed_at IS NOT NULL
		FROM orders o
		WHERE o.id=$1 AND o.organization_id=$2 AND o.location_id=$3
		FOR UPDATE
	`, in.OrderID, s.OrganizationID, s.LocationID).Scan(&orderCode, &status, &total, &completed, &channel, &billClosed)
	return orderCode, status, total, completed, channel, billClosed, billingError(err)
}
func (r *Payments) PaidForOrder(ctx context.Context, s scope, in domain.PaymentInput) (float64, error) {
	var paid float64
	err := r.db(ctx).QueryRow(ctx, `
		SELECT COALESCE(sum(
		  p.amount-COALESCE((SELECT sum(pr.amount) FROM payment_refunds pr WHERE pr.payment_id=p.id AND pr.organization_id=p.organization_id AND pr.location_id=p.location_id),0)
		),0)::float8
		FROM payments p
		WHERE p.order_id=$1 AND p.organization_id=$2 AND p.location_id=$3
	`, in.OrderID, s.OrganizationID, s.LocationID).Scan(&paid)
	return paid, billingError(err)
}

// platformPaidSQL reconoce el pedido externo que el cliente ya pagó en la app: la
// plataforma informa de forma explícita que el local no debe cobrar nada.
const platformPaidSQL = `EXISTS(SELECT 1 FROM delivery_external_orders e
		  WHERE e.order_id=o.id AND e.organization_id=o.organization_id AND e.location_id=o.location_id
		    AND e.payload->'amounts'->>'restaurantCollectMinor'='0')`

func (r *Payments) ExternalOrderTerms(ctx context.Context, s scope, orderID string) (domain.ExternalOrderTerms, error) {
	var terms domain.ExternalOrderTerms
	err := r.db(ctx).QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM delivery_external_orders e
		  WHERE e.order_id=o.id AND e.organization_id=o.organization_id AND e.location_id=o.location_id),`+platformPaidSQL+`
		FROM orders o WHERE o.id=$1 AND o.organization_id=$2 AND o.location_id=$3`,
		orderID, s.OrganizationID, s.LocationID).Scan(&terms.External, &terms.PlatformPaid)
	return terms, billingError(err)
}

// EnsurePlatformMethod crea el medio del sistema la primera vez que se usa.
func (r *Payments) EnsurePlatformMethod(ctx context.Context, s scope) error {
	_, err := r.db(ctx).Exec(ctx, `
		INSERT INTO payment_methods(organization_id,code,name,description,active,sales_enabled,expenses_enabled,affects_cash,sort_order,system)
		VALUES($1,$2,$3,'Pagado por el cliente en la app de delivery',true,false,false,false,9999,true)
		ON CONFLICT (organization_id,code) DO NOTHING
	`, s.OrganizationID, domain.PlatformPaymentMethod, domain.PlatformPaymentMethodName)
	return billingError(err)
}
func (r *Payments) CreatePayment(ctx context.Context, s scope, in domain.PaymentInput, shiftID string) (string, error) {
	var id string
	err := r.db(ctx).QueryRow(ctx, `
		INSERT INTO payments(organization_id,location_id,order_id,shift_id,method,amount,reference,created_by)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8)
		RETURNING id::text
	`, s.OrganizationID, s.LocationID, in.OrderID, shiftID, in.Method, in.Amount, in.Reference, s.UserID).Scan(&id)
	return id, billingError(err)
}
func (r *Payments) SaleMovement(ctx context.Context, s scope, in domain.PaymentInput, shiftID string, id string, orderCode string) (int64, error) {
	tag, err := r.db(ctx).Exec(ctx, `
			INSERT INTO cash_movements(
			  organization_id,location_id,shift_id,movement_type,source_type,source_id,
			  amount,reason,note,created_by
			)
			VALUES($1,$2,$3,'income','cash_sale',$4::uuid,$5,$6,$7,$8)
		`, s.OrganizationID, s.LocationID, shiftID, id, in.Amount, "Cobro "+orderCode, in.Reference, s.UserID)
	return tag.RowsAffected(), billingError(err)
}
func (r *Payments) LockRefundPayment(ctx context.Context, s scope, id string) (bool, string, string, float64, bool, bool, float64, error) {
	var affectsCash bool
	var orderCode string
	var orderStatus string
	var amount float64
	var completed bool
	var salon bool
	var refunded float64
	err := r.db(ctx).QueryRow(ctx, `
		SELECT pm.affects_cash,o.code,o.status,p.amount::float8,o.completed_at IS NOT NULL,(o.channel='salon' OR (o.channel='whatsapp' AND o.table_id IS NOT NULL)),
		       COALESCE((SELECT sum(pr.amount) FROM payment_refunds pr WHERE pr.payment_id=p.id AND pr.organization_id=p.organization_id AND pr.location_id=p.location_id),0)::float8
		FROM payments p
		JOIN payment_methods pm ON pm.organization_id=p.organization_id AND pm.code=p.method
		JOIN orders o ON o.id=p.order_id AND o.organization_id=p.organization_id AND o.location_id=p.location_id
		WHERE p.id=$1 AND p.organization_id=$2 AND p.location_id=$3
		FOR UPDATE
	`, id, s.OrganizationID, s.LocationID).Scan(&affectsCash, &orderCode, &orderStatus, &amount, &completed, &salon, &refunded)
	return affectsCash, orderCode, orderStatus, amount, completed, salon, refunded, billingError(err)
}
func (r *Payments) CreateRefund(ctx context.Context, s scope, id string, in domain.RefundInput, shiftID string) (string, error) {
	var refundID string
	err := r.db(ctx).QueryRow(ctx, `
		INSERT INTO payment_refunds(organization_id,location_id,payment_id,shift_id,amount,reason,note,created_by)
		VALUES($1,$2,$3,$4,$5,$6,$7,$8)
		RETURNING id::text
	`, s.OrganizationID, s.LocationID, id, shiftID, in.Amount, in.Reason, in.Note, s.UserID).Scan(&refundID)
	return refundID, billingError(err)
}
func (r *Payments) RefundMovement(ctx context.Context, s scope, in domain.RefundInput, shiftID string, refundID string, orderCode string) (int64, error) {
	tag, err := r.db(ctx).Exec(ctx, `
			INSERT INTO cash_movements(
			  organization_id,location_id,shift_id,movement_type,source_type,source_id,
			  amount,reason,note,created_by
			)
			VALUES($1,$2,$3,'expense','cash_refund',$4::uuid,$5,$6,$7,$8)
		`, s.OrganizationID, s.LocationID, shiftID, refundID, in.Amount, "Devolución "+orderCode, in.Note, s.UserID)
	return tag.RowsAffected(), billingError(err)
}
func (r *Payments) LockBatchOrder(ctx context.Context, s scope, in domain.PaymentBatchInput) (string, string, float64, bool, string, bool, error) {
	var orderCode string
	var status string
	var orderTotal float64
	var completed bool
	var channel string
	var billClosed bool
	err := r.db(ctx).QueryRow(ctx, `
		SELECT o.code,o.status,o.total::float8,o.completed_at IS NOT NULL,(CASE WHEN o.channel='whatsapp' AND o.table_id IS NOT NULL THEN 'salon' ELSE o.channel END),o.bill_closed_at IS NOT NULL
		FROM orders o
		WHERE o.id=$1 AND o.organization_id=$2 AND o.location_id=$3
		FOR UPDATE
	`, in.OrderID, s.OrganizationID, s.LocationID).Scan(&orderCode, &status, &orderTotal, &completed, &channel, &billClosed)
	return orderCode, status, orderTotal, completed, channel, billClosed, billingError(err)
}
func (r *Payments) BatchPaid(ctx context.Context, s scope, in domain.PaymentBatchInput) (float64, error) {
	var paid float64
	err := r.db(ctx).QueryRow(ctx, `
		SELECT COALESCE(sum(
		  p.amount-COALESCE((SELECT sum(pr.amount) FROM payment_refunds pr WHERE pr.payment_id=p.id AND pr.organization_id=p.organization_id AND pr.location_id=p.location_id),0)
		),0)::float8
		FROM payments p
		WHERE p.order_id=$1 AND p.organization_id=$2 AND p.location_id=$3
	`, in.OrderID, s.OrganizationID, s.LocationID).Scan(&paid)
	return paid, billingError(err)
}
func (r *Payments) CreateBatchPayment(ctx context.Context, s scope, in domain.PaymentBatchInput, shiftID string, p domain.PaymentLine) (string, error) {
	var id string
	err := r.db(ctx).QueryRow(ctx, `
			INSERT INTO payments(organization_id,location_id,order_id,shift_id,method,amount,reference,created_by)
			VALUES($1,$2,$3,$4,$5,$6,$7,$8)
			RETURNING id::text
		`, s.OrganizationID, s.LocationID, in.OrderID, shiftID, p.Method, p.Amount, p.Reference, s.UserID).Scan(&id)
	return id, billingError(err)
}
func (r *Payments) BatchSaleMovement(ctx context.Context, s scope, shiftID string, id string, p domain.PaymentLine, orderCode string) (int64, error) {
	tag, err := r.db(ctx).Exec(ctx, `
				INSERT INTO cash_movements(
				  organization_id,location_id,shift_id,movement_type,source_type,source_id,
				  amount,reason,note,created_by
				)
				VALUES($1,$2,$3,'income','cash_sale',$4::uuid,$5,$6,$7,$8)
			`, s.OrganizationID, s.LocationID, shiftID, id, p.Amount, "Cobro "+orderCode, p.Reference, s.UserID)
	return tag.RowsAffected(), billingError(err)
}

// posLocationTimezoneSQL lee la zona horaria del local en una subconsulta escalar.
// Unir locations en el FROM impedía recorrer orders en el orden de
// orders_location_created_idx: Ventas sin rango ordenaba todo el historial pagado
// para servir una página profunda (70-85 ms → 1,5-7 ms con un año de pedidos).
const posLocationTimezoneSQL = `(SELECT timezone FROM locations WHERE id=$2 AND organization_id=$1)`

// posPaymentReadySQL es la misma regla que domain.PaymentReady en SQL: pedido
// sin finalizar; cuenta de mesa (Salón o pedido QR con mesa) con la cuenta
// cerrada; mostrador siempre; los demás canales en «listo», «en_camino» o
// «entregado». Si cambia una, cambia la otra
// (payment_readiness_test.go las compara).
const posPaymentReadySQL = ` AND o.completed_at IS NULL AND (o.channel='mostrador' OR ((o.channel='salon' OR (o.channel='whatsapp' AND o.table_id IS NOT NULL)) AND o.bill_closed_at IS NOT NULL) OR (o.channel NOT IN ('salon','mostrador') AND NOT (o.channel='salon' OR (o.channel='whatsapp' AND o.table_id IS NOT NULL)) AND o.status IN ('listo','en_camino','entregado')))`

func (r *Payments) POSOrders(ctx context.Context, s scope, f application.POSFilter) (application.POSPage, error) {
	out := application.POSPage{Page: f.Page, PageSize: f.Size}
	page, size, q, from, to, status := f.Page, f.Size, f.Query, f.From, f.To, f.Status
	// o.paid_amount es el cobrado neto que mantienen los triggers de cobros y
	// devoluciones (migración 000110). Filtrar y totalizar con esa columna evita
	// calcular los cobros de cada pedido del local; «por cobrar» usa el índice
	// parcial orders_pos_unpaid_idx.
	filter := ""
	switch status {
	case "unpaid":
		filter = " AND o.paid_amount < o.total"
	case "pending":
		filter = " AND o.paid_amount <= 0.00001 AND o.total > 0.00001"
	case "partial":
		filter = " AND o.paid_amount > 0.00001 AND o.paid_amount < o.total"
	case "paid":
		filter = " AND o.paid_amount >= o.total"
	}
	if f.Ready {
		// Un pago detectado nunca corresponde a un pedido ya pagado en la app.
		filter += posPaymentReadySQL + ` AND NOT ` + platformPaidSQL
	}

	// Ventas fecha cada pedido por su último cobro, el mismo criterio con que el
	// Dashboard y Caja cuentan lo cobrado: un pedido registrado anoche y cobrado
	// hoy es venta de hoy. Sin cobros (total cero) vale la fecha de registro.
	baseFrom := `
		FROM orders o
		LEFT JOIN tables t
		  ON t.id=o.table_id
		 AND t.organization_id=o.organization_id
		 AND t.location_id=o.location_id
		LEFT JOIN LATERAL (
		  SELECT max(lp.created_at) AS paid_at FROM payments lp
		  WHERE lp.order_id=o.id AND lp.organization_id=o.organization_id AND lp.location_id=o.location_id
		) last_payment ON true
	`
	const paidAtSQL = `COALESCE(last_payment.paid_at,o.courtesy_closed_at,o.created_at)`
	inRange := func(column string) string {
		return `($4='' OR ` + column + ` >= (NULLIF($4,'')::date::timestamp AT TIME ZONE ` + posLocationTimezoneSQL + `))
		AND ($5='' OR ` + column + ` < ((NULLIF($5,'')::date + interval '1 day') AT TIME ZONE ` + posLocationTimezoneSQL + `))`
	}
	order := `o.created_at DESC,o.id DESC`
	if status == "paid" {
		order = paidAtSQL + ` DESC,o.id DESC`
	}
	where := `
		o.organization_id=$1 AND o.location_id=$2 AND o.status<>'cancelado'
		AND ($3='' OR o.code ILIKE '%'||$3||'%' OR o.customer_name ILIKE '%'||$3||'%'
		  OR COALESCE(t.name,'') ILIKE '%'||$3||'%')
		-- Con rango, los cobros del rango (índice por local y fecha) acotan los
		-- candidatos antes de calcular el último cobro de cada pedido.
		AND (($4='' AND $5='') OR o.id IN (
		      SELECT window_payment.order_id FROM payments window_payment
		      WHERE window_payment.organization_id=$1 AND window_payment.location_id=$2
		        AND ` + inRange("window_payment.created_at") + `)
		  OR (` + inRange("o.created_at") + ` AND NOT EXISTS(
		      SELECT 1 FROM payments np WHERE np.order_id=o.id AND np.organization_id=$1 AND np.location_id=$2)))
		AND ` + inRange(paidAtSQL) + `
		AND ($6='' OR (o.completed_at IS NULL AND o.paid_amount < o.total)
		 OR EXISTS(SELECT 1 FROM payments cp WHERE cp.order_id=o.id AND cp.organization_id=$1 AND cp.location_id=$2 AND cp.shift_id=NULLIF($6,'')::uuid))
		AND ($6='' OR ((o.channel='salon' OR o.channel='whatsapp') AND o.table_id IS NOT NULL AND o.waiter_id=$7))
	` + filter

	var totalCount int
	// El selector coteja los mismos canales del dashboard; «sa» continúa siendo texto.
	where += ` AND ($8='' OR (CASE WHEN o.channel='mostrador' THEN 'recojo' ELSE o.channel END)=$8)`
	batch := &pgx.Batch{}
	batch.Queue("SELECT count(*),COALESCE(sum(o.paid_amount),0)::text "+baseFrom+" WHERE "+where, s.OrganizationID, s.LocationID, q, from, to, f.CollectionShiftID, s.UserID, f.Channel)
	batch.Queue(`
		SELECT o.id::text,o.code,o.channel,o.status,o.customer_name,
		       COALESCE(t.name,''),
		       o.total::text,
		       o.paid_amount::text,
		       GREATEST(o.total-o.paid_amount,0)::text,
		       CASE
		         WHEN o.paid_amount >= o.total THEN 'paid'
		         WHEN o.paid_amount <= 0.00001 THEN 'pending'
		         ELSE 'partial'
		       END,
		       to_char(o.created_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),
		       to_char(last_payment.paid_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),
		       -- Medios con saldo neto positivo: solo para las filas de la página.
		       COALESCE((
		         SELECT array_agg(DISTINCT pm.name ORDER BY pm.name)
		         FROM payments p
		         JOIN payment_methods pm ON pm.organization_id=p.organization_id AND pm.code=p.method
		         WHERE p.order_id=o.id AND p.organization_id=o.organization_id AND p.location_id=o.location_id
		           AND p.amount-COALESCE((
		             SELECT sum(pr.amount) FROM payment_refunds pr
		             WHERE pr.payment_id=p.id AND pr.organization_id=p.organization_id AND pr.location_id=p.location_id
		           ),0)>0
		       ),'{}'::text[]),o.bill_closed_at IS NOT NULL,COALESCE(o.waiter_id::text,''),
		       COALESCE((SELECT string_agg(trim_scale(i.qty)::text||' × '||i.name,', ' ORDER BY i.created_at,i.id)
		         FROM order_items i WHERE i.order_id=o.id AND i.organization_id=o.organization_id),'')
	`+baseFrom+`
		WHERE `+where+`
		ORDER BY `+order+`
		LIMIT $9 OFFSET $10
	`, s.OrganizationID, s.LocationID, q, from, to, f.CollectionShiftID, s.UserID, f.Channel, size, (page-1)*size)
	results := r.db(ctx).SendBatch(ctx, batch)
	defer results.Close()
	if err := results.QueryRow().Scan(&totalCount, &out.AmountTotal); err != nil {
		return out, err
	}
	rows, err := results.Query()
	if err != nil {
		return out, err
	}
	defer rows.Close()

	items := []domain.PosOrderSummary{}
	for rows.Next() {
		var item domain.PosOrderSummary
		if err := rows.Scan(
			&item.ID, &item.Code, &item.Channel, &item.Status, &item.CustomerName, &item.TableName,
			&item.Total, &item.PaidAmount, &item.RemainingAmount, &item.PaymentStatus, &item.CreatedAt,
			&item.PaidAt, &item.PaymentMethods, &item.BillClosed, &item.WaiterID, &item.ItemsText,
		); err != nil {
			return out, err
		}
		item.Origin = ordercontracts.Origin(item.Channel)
		item.Channel = ordercontracts.NormalizeChannel(item.Channel)
		items = append(items, item)
	}
	if err := rows.Err(); err != nil {
		return out, err
	}
	out.Items = items
	out.Total = totalCount
	return out, rows.Err()
}
func (r *Payments) ReceiptContext(ctx context.Context, s scope) (domain.PaymentReceiptContext, error) {
	var identity domain.PaymentReceiptContext
	err := r.db(ctx).QueryRow(ctx, `SELECT COALESCE(NULLIF(org.trade_name,''),org.legal_name),org.legal_name,org.tax_id,
 loc.name,loc.address,loc.phone,fp.country_code,loc.timezone,fp.currency,fp.currency_symbol,fp.currency_position,fp.currency_decimals,fp.id::text
 FROM locations loc JOIN organizations org ON org.id=loc.organization_id
 JOIN organization_fiscal_profiles fp ON fp.id=loc.fiscal_profile_id AND fp.organization_id=loc.organization_id
 WHERE loc.id=$1 AND loc.organization_id=$2`, s.LocationID, s.OrganizationID).Scan(
		&identity.OrganizationName, &identity.LegalName, &identity.TaxID, &identity.LocationName, &identity.Address, &identity.Phone,
		&identity.Country, &identity.Timezone, &identity.Currency, &identity.CurrencySymbol, &identity.CurrencyPosition, &identity.CurrencyDecimals, &identity.FiscalProfileID)
	return identity, billingError(err)
}

// CustomerDocument returns the identity document of an order's customer; empty
// values when the order has no customer or the customer has no document.
func (r *Payments) CustomerDocument(ctx context.Context, s scope, customerID string) (string, string, error) {
	if customerID == "" {
		return "", "", nil
	}
	var documentType, documentNumber string
	err := r.db(ctx).QueryRow(ctx, `SELECT document_type,document_number FROM customers WHERE id=$1::uuid AND organization_id=$2`,
		customerID, s.OrganizationID).Scan(&documentType, &documentNumber)
	if errors.Is(err, pgx.ErrNoRows) {
		return "", "", nil
	}
	return documentType, documentNumber, billingError(err)
}
