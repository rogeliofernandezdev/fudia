package postgres

import (
	"context"
	"encoding/json"
	"errors"

	"github.com/foods-platform/foods-backend/internal/modules/billing/application"
	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/jackc/pgx/v5"
	"github.com/jackc/pgx/v5/pgconn"
)

type Benefits struct{ *Payments }

func NewBenefits(payments *Payments) *Benefits { return &Benefits{payments} }
func benefitStorage(err error) error {
	if err == nil {
		return nil
	}
	if errors.Is(err, pgx.ErrNoRows) {
		return apperror.New(apperror.Conflict, "benefit_changed", "El registro cambió, está inactivo o no pertenece a esta empresa. Actualiza los datos.")
	}
	var p *pgconn.PgError
	if errors.As(err, &p) && (p.Code == "23505" || p.Code == "23503" || p.Code == "23514") {
		return apperror.New(apperror.Conflict, "benefit_conflict", "Revisa el nombre, el grupo y la pertenencia del beneficiario a esta empresa.")
	}
	return apperror.Wrap(apperror.Unavailable, "benefits_unavailable", "No pudimos completar la operación de beneficios.", err)
}

const benefitSubjectSQL = `
 SELECT e.id AS subject_id,'staff'::text AS kind,e.data->>'name' AS name,COALESCE(e.document,'') AS document,
  COALESCE((SELECT (t->>'active')::boolean FROM jsonb_array_elements(e.data->'terms') t
   WHERE t->>'effectiveFrom'<=CURRENT_DATE::text ORDER BY t->>'effectiveFrom' DESC LIMIT 1),COALESCE((e.data->>'active')::boolean,true)) AS active
 FROM attendance_employees e WHERE e.organization_id=$1
 UNION ALL SELECT sp.id,'supplier',sp.name,COALESCE(sp.document_number,''),sp.active FROM third_parties sp
 WHERE sp.organization_id=$1 AND ($3 OR EXISTS(SELECT 1 FROM benefit_memberships m WHERE m.organization_id=$1 AND m.third_party_id=sp.id))`

func (r *Benefits) Workspace(ctx context.Context, s scope, admin, includeExternalDirectory bool) (application.BenefitWorkspace, error) {
	var raw []byte
	err := r.db(ctx).QueryRow(ctx, `WITH subjects AS (`+benefitSubjectSQL+`), members AS (
  SELECT m.id,m.group_id,m.active,sub.kind,sub.subject_id,sub.name,sub.document,g.name AS group_name,g.percentage,g.revision AS group_revision,
   (m.active AND g.active AND sub.active) AS eligible
  FROM benefit_memberships m JOIN benefit_groups g ON g.id=m.group_id AND g.organization_id=m.organization_id
  JOIN subjects sub ON sub.subject_id=COALESCE(m.employee_id,m.third_party_id) AND sub.kind=CASE WHEN m.employee_id IS NOT NULL THEN 'staff' ELSE 'supplier' END
  WHERE m.organization_id=$1
 ) SELECT jsonb_build_object(
 'groups',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'description',description,'percentage',percentage::text,'active',active,'version',revision::text) ORDER BY name) FROM benefit_groups WHERE organization_id=$1 AND ($2 OR active)),'[]'::jsonb),
 'members',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'kind',kind,'subjectId',subject_id,'name',name,'document',document,'groupId',group_id,'groupName',group_name,'percentage',percentage::text,'active',active,'groupVersion',group_revision::text) ORDER BY name) FROM members WHERE $2 OR eligible),'[]'::jsonb),
 'subjects',COALESCE((SELECT jsonb_agg(jsonb_build_object('subjectId',subject_id,'kind',kind,'name',name,'document',document,'active',active) ORDER BY name) FROM subjects WHERE $2 AND active AND (kind='staff' OR $3)),'[]'::jsonb),
 'externals',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',sp.id,'name',sp.name,'taxId',COALESCE(sp.document_number,''),'email',sp.email,'phone',sp.phone,'active',sp.active,'groupId',COALESCE(bm.group_id::text,''),'groupName',COALESCE(bg.name,'')) ORDER BY sp.name) FROM third_parties sp LEFT JOIN benefit_memberships bm ON bm.third_party_id=sp.id AND bm.organization_id=sp.organization_id AND bm.active LEFT JOIN benefit_groups bg ON bg.id=bm.group_id AND bg.organization_id=bm.organization_id WHERE sp.organization_id=$1 AND $2 AND $3),'[]'::jsonb),
 'reasons',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name) ORDER BY name) FROM benefit_reasons WHERE active),'[]'::jsonb),
 'history',COALESCE((SELECT jsonb_agg(x.data ORDER BY x.at DESC) FROM (
 SELECT ev.created_at AS at,jsonb_build_object('action',ev.action,'name',COALESCE(ev.after_data->>'name',ev.before_data->>'name','Beneficiario'),'actor',u.full_name,'createdAt',ev.created_at,'before',ev.before_data,'after',ev.after_data) AS data
 FROM benefit_events ev JOIN users u ON u.id=ev.created_by WHERE ev.organization_id=$1 AND $2 ORDER BY ev.created_at DESC LIMIT 100) x),'[]'::jsonb))`, s.OrganizationID, admin, includeExternalDirectory).Scan(&raw)
	var out application.BenefitWorkspace
	if err == nil {
		err = json.Unmarshal(raw, &out)
	}
	return out, benefitStorage(err)
}
func (r *Benefits) SaveGroup(ctx context.Context, s scope, id string, in domain.BenefitGroupInput) (domain.BenefitGroup, error) {
	var out domain.BenefitGroup
	query := `WITH saved AS (INSERT INTO benefit_groups(organization_id,name,description,percentage,active,created_by,updated_by) VALUES($1,$2,$3,$4,$5,$6,$6) RETURNING *),
 event AS (INSERT INTO benefit_events(organization_id,location_id,entity_id,action,after_data,created_by) SELECT $1,$7,id,'group.created',to_jsonb(saved),$6 FROM saved)
 SELECT id::text,name,description,percentage::text,active,revision::text FROM saved`
	args := []any{s.OrganizationID, in.Name, in.Description, in.Percentage, in.Active, s.UserID, s.LocationID}
	if id != "" {
		query = `WITH previous AS MATERIALIZED (SELECT * FROM benefit_groups WHERE id=$8 AND organization_id=$1 FOR UPDATE),
 saved AS (UPDATE benefit_groups SET name=$2,description=$3,percentage=$4,active=$5,updated_by=$6,updated_at=now(),revision=nextval('async_signal_revision_seq') WHERE id=$8 AND organization_id=$1 AND revision::text=$9 RETURNING *),
 event AS (INSERT INTO benefit_events(organization_id,location_id,entity_id,action,before_data,after_data,created_by) SELECT $1,$7,saved.id,'group.updated',to_jsonb(previous),to_jsonb(saved),$6 FROM saved,previous)
 SELECT id::text,name,description,percentage::text,active,revision::text FROM saved`
		args = append(args, id, in.Version)
	}
	err := r.db(ctx).QueryRow(ctx, query, args...).Scan(&out.ID, &out.Name, &out.Description, &out.Percentage, &out.Active, &out.Version)
	return out, benefitStorage(err)
}
func (r *Benefits) SaveMember(ctx context.Context, s scope, in domain.BenefitMemberInput) (string, error) {
	var id string
	// A single upsert updates the one association used by both entry points.
	column := "employee_id"
	owner := `SELECT id FROM attendance_employees WHERE id=$2 AND organization_id=$1 FOR SHARE`
	if in.Kind == "external" {
		column = "third_party_id"
		owner = `SELECT id FROM third_parties WHERE id=$2 AND organization_id=$1 AND (active OR NOT $4) FOR SHARE`
	}
	if in.Kind == "supplier" {
		column = "third_party_id"
		// Old clients sent the operational supplier ID. IDs from another tenant never resolve.
		owner = `SELECT id FROM third_parties WHERE organization_id=$1 AND (active OR NOT $4)
			AND (id=$2 OR id=(SELECT third_party_id FROM suppliers WHERE organization_id=$1 AND id=$2)) FOR SHARE`
	}
	query := `WITH owner AS MATERIALIZED (` + owner + `),
 grp AS MATERIALIZED (SELECT id FROM benefit_groups WHERE id=$3 AND organization_id=$1 AND (active OR NOT $4) FOR SHARE),
 previous AS MATERIALIZED (SELECT to_jsonb(m) AS data FROM benefit_memberships m WHERE m.organization_id=$1 AND m.` + column + `=(SELECT id FROM owner) FOR UPDATE),
 saved AS (INSERT INTO benefit_memberships(organization_id,` + column + `,group_id,active,updated_by)
 SELECT $1,owner.id,grp.id,$4,$5 FROM owner,grp
 ON CONFLICT(organization_id,` + column + `) DO UPDATE SET group_id=EXCLUDED.group_id,active=EXCLUDED.active,updated_by=$5,updated_at=now() RETURNING *),
 event AS (INSERT INTO benefit_events(organization_id,location_id,entity_id,action,before_data,after_data,created_by)
 SELECT $1,$6,id,'member.updated',(SELECT data FROM previous),to_jsonb(saved),$5 FROM saved)
 SELECT id::text FROM saved`
	err := r.db(ctx).QueryRow(ctx, query, s.OrganizationID, in.SubjectID, in.GroupID, in.Active, s.UserID, s.LocationID).Scan(&id)
	return id, benefitStorage(err)
}
func (r *Benefits) EligibleMember(ctx context.Context, s scope, id string) (domain.BenefitMember, error) {
	var out domain.BenefitMember
	err := r.db(ctx).QueryRow(ctx, `WITH locked AS MATERIALIZED (
	 SELECT m.*,g.name AS group_name,g.percentage,g.revision AS group_revision FROM benefit_memberships m
 JOIN benefit_groups g ON g.id=m.group_id AND g.organization_id=m.organization_id
 WHERE m.id=$2 AND m.organization_id=$1 AND m.active AND g.active FOR SHARE OF m,g
 ), employee AS MATERIALIZED (SELECT e.id,e.document,e.data FROM attendance_employees e JOIN locked m ON m.employee_id=e.id AND m.organization_id=e.organization_id FOR SHARE OF e),
 supplier AS MATERIALIZED (SELECT sp.id,sp.name,sp.document_number FROM third_parties sp JOIN locked m ON m.third_party_id=sp.id AND m.organization_id=sp.organization_id WHERE sp.active FOR SHARE OF sp)
 SELECT m.id::text,CASE WHEN e.id IS NOT NULL THEN 'staff' ELSE 'supplier' END,COALESCE(e.id,sp.id)::text,
 COALESCE(e.data->>'name',sp.name),COALESCE(e.document,sp.document_number,''),m.group_id::text,m.group_name,m.percentage::text,true,m.group_revision::text
 FROM locked m LEFT JOIN employee e ON true LEFT JOIN supplier sp ON true
 WHERE (e.id IS NOT NULL AND COALESCE((SELECT (t->>'active')::boolean FROM jsonb_array_elements(e.data->'terms') t WHERE t->>'effectiveFrom'<=CURRENT_DATE::text ORDER BY t->>'effectiveFrom' DESC LIMIT 1),COALESCE((e.data->>'active')::boolean,true))) OR sp.id IS NOT NULL`, s.OrganizationID, id).Scan(&out.ID, &out.Kind, &out.SubjectID, &out.Name, &out.Document, &out.GroupID, &out.GroupName, &out.Percentage, &out.Active, &out.GroupVersion)
	return out, benefitStorage(err)
}
func (r *Benefits) SourceLines(ctx context.Context, s scope, id string) ([]domain.BenefitSourceLine, error) {
	rows, err := r.db(ctx).Query(ctx, `SELECT i.id::text,i.name,i.qty::text,i.unit_price::text,
 COALESCE((SELECT sum(bi.qty) FROM order_benefit_items bi JOIN order_benefits b ON b.id=bi.benefit_id AND b.organization_id=bi.organization_id WHERE bi.order_item_id=i.id AND bi.organization_id=i.organization_id AND b.voided_at IS NULL),0)::text,c.total_cost::text
 FROM order_items i JOIN orders o ON o.id=i.order_id AND o.organization_id=i.organization_id
 LEFT JOIN order_item_cost_snapshots c ON c.order_item_id=i.id AND c.organization_id=i.organization_id AND c.location_id=o.location_id
 WHERE i.order_id=$1 AND i.organization_id=$2 AND o.location_id=$3 ORDER BY i.created_at,i.id`, id, s.OrganizationID, s.LocationID)
	if err != nil {
		return nil, benefitStorage(err)
	}
	defer rows.Close()
	out := []domain.BenefitSourceLine{}
	for rows.Next() {
		var line domain.BenefitSourceLine
		if err = rows.Scan(&line.ID, &line.Name, &line.Qty, &line.UnitPrice, &line.UsedQty, &line.TotalCost); err != nil {
			return nil, benefitStorage(err)
		}
		out = append(out, line)
	}
	return out, benefitStorage(rows.Err())
}
func (r *Benefits) Applied(ctx context.Context, s scope, id string) ([]domain.AppliedBenefit, error) {
	var raw []byte
	err := r.db(ctx).QueryRow(ctx, `SELECT COALESCE(jsonb_agg(jsonb_build_object('id',b.id,'kind',b.kind,'groupName',b.group_name,'beneficiaryName',b.beneficiary_name,'percentage',b.percentage::text,'amount',b.amount::text,'reason',b.reason,'notes',b.notes,'credentialVerified',b.credential_verified,'createdBy',u.full_name,'authorizedBy',COALESCE(au.full_name,''),'createdAt',b.created_at,'voided',b.voided_at IS NOT NULL,'voidedBy',COALESCE(vu.full_name,''),'voidedAt',COALESCE(to_char(b.voided_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),''),'voidReason',b.void_reason,
 'lines',COALESCE((SELECT jsonb_agg(jsonb_build_object('orderItemId',bi.order_item_id,'name',bi.name,'qty',bi.qty::text,'unitPrice',bi.unit_price::text,'amount',bi.amount::text,'cost',bi.cost::text) ORDER BY bi.order_item_id) FROM order_benefit_items bi WHERE bi.benefit_id=b.id AND bi.organization_id=b.organization_id),'[]'::jsonb)) ORDER BY b.created_at,b.id),'[]'::jsonb)
 FROM order_benefits b JOIN users u ON u.id=b.created_by LEFT JOIN users au ON au.id=b.authorized_by LEFT JOIN users vu ON vu.id=b.voided_by WHERE b.organization_id=$1 AND b.location_id=$2 AND b.order_id=$3`, s.OrganizationID, s.LocationID, id).Scan(&raw)
	out := []domain.AppliedBenefit{}
	if err == nil {
		err = json.Unmarshal(raw, &out)
	}
	return out, benefitStorage(err)
}
func (r *Benefits) LockedOrderHasFinancials(ctx context.Context, s scope, id string) (bool, error) {
	var out bool
	err := r.db(ctx).QueryRow(ctx, `SELECT EXISTS(SELECT 1 FROM payments WHERE order_id=$1 AND organization_id=$2 AND location_id=$3) OR EXISTS(SELECT 1 FROM fiscal_documents WHERE order_id=$1 AND organization_id=$2 AND location_id=$3 AND status NOT IN ('CANCELLED','REJECTED'))`, id, s.OrganizationID, s.LocationID).Scan(&out)
	return out, benefitStorage(err)
}
func (r *Benefits) Reason(ctx context.Context, id string) (string, error) {
	var name string
	err := r.db(ctx).QueryRow(ctx, `SELECT name FROM benefit_reasons WHERE id=$1 AND active`, id).Scan(&name)
	return name, benefitStorage(err)
}
func (r *Benefits) InsertBenefit(ctx context.Context, s scope, id string, in domain.BenefitInput, m domain.BenefitMember, calc domain.BenefitCalculation, reason, authorizedBy string) (string, error) {
	var saved string
	percentage := m.Percentage
	if in.Kind == "courtesy" {
		percentage = "100"
	}
	lines, err := json.Marshal(calc.Lines)
	if err != nil {
		return "", err
	}
	err = r.db(ctx).QueryRow(ctx, `WITH saved AS (
 INSERT INTO order_benefits(organization_id,location_id,order_id,kind,membership_id,group_id,group_name,beneficiary_name,percentage,amount,reason_id,reason,notes,credential_verified,created_by,authorized_by,cash_shift_id,cash_shift_pending,third_party_id)
 VALUES($1,$2,$3,$4,NULLIF($5,'')::uuid,NULLIF($6,'')::uuid,$7,$8,$9,$10,NULLIF($11,''),$12,$13,$14,$15,NULLIF($17,'')::uuid,NULLIF($18,'')::uuid,$18='',(SELECT third_party_id FROM benefit_memberships WHERE organization_id=$1 AND id=NULLIF($5,'')::uuid)) RETURNING *),
 lines AS (INSERT INTO order_benefit_items(benefit_id,order_id,organization_id,order_item_id,name,qty,unit_price,amount,cost)
 SELECT saved.id,$3,$1,x."orderItemId",x.name,x.qty,x."unitPrice",x.amount,x.cost FROM saved,jsonb_to_recordset($16::jsonb) AS x("orderItemId" uuid,name text,qty numeric,"unitPrice" numeric,amount numeric,cost numeric) RETURNING cost,name),
 cost AS (SELECT sum(cost) AS amount,string_agg(name,', ' ORDER BY name) AS names,count(*) FILTER(WHERE cost IS NULL) AS missing FROM lines),
 category AS (INSERT INTO expense_categories(organization_id,name)
 SELECT $1,'Cortesías' FROM cost WHERE $4='courtesy' AND cost.amount>0
 ON CONFLICT (organization_id,lower(name)) DO UPDATE SET name=expense_categories.name RETURNING id),
 expense AS (INSERT INTO expenses(organization_id,location_id,category_id,business_date,description,amount,payment_method,reference,notes,created_by,benefit_id)
 SELECT $1,$2,category.id,(saved.created_at AT TIME ZONE l.timezone)::date,left('Cortesía: '||cost.names,180),round(cost.amount,2),NULL,o.code,
 left(concat('Costo histórico de preparación; sin salida de efectivo.',CASE WHEN cost.missing>0 THEN ' Costo parcial: hay productos sin costo histórico.' ELSE '' END,CASE WHEN $13<>'' THEN ' '||$13 ELSE '' END),500),$15,saved.id
 FROM saved,cost,category,orders o,locations l WHERE o.id=$3 AND o.organization_id=$1 AND l.id=$2 AND l.organization_id=$1 AND round(cost.amount,2)>0),
 event AS (INSERT INTO benefit_events(organization_id,location_id,entity_id,action,after_data,created_by) SELECT $1,$2,id,'benefit.applied',to_jsonb(saved),$15 FROM saved)
 SELECT id::text FROM saved`, s.OrganizationID, s.LocationID, id, in.Kind, m.ID, m.GroupID, m.GroupName, m.Name, percentage, calc.Amount, in.ReasonID, reason, in.Notes, in.CredentialVerified, s.UserID, lines, authorizedBy, in.ShiftID).Scan(&saved)
	return saved, benefitStorage(err)
}

func (r *Benefits) AssignPendingBenefitsToShift(ctx context.Context, s scope, orderID, shiftID string) error {
	_, err := r.db(ctx).Exec(ctx, `
 UPDATE order_benefits SET cash_shift_id=$4, cash_shift_pending=false
 WHERE organization_id=$1 AND location_id=$2 AND order_id=$3
   AND cash_shift_pending AND voided_at IS NULL`, s.OrganizationID, s.LocationID, orderID, shiftID)
	return err
}

func (r *Benefits) VoidBenefit(ctx context.Context, s scope, orderID, id, reason string) error {
	var saved string
	err := r.db(ctx).QueryRow(ctx, `WITH previous AS MATERIALIZED(SELECT * FROM order_benefits WHERE id=$1 AND order_id=$2 AND organization_id=$3 AND location_id=$4 AND voided_at IS NULL FOR UPDATE),
 saved AS (UPDATE order_benefits SET voided_at=now(),voided_by=$5,void_reason=$6 WHERE id IN (SELECT id FROM previous) RETURNING *),
 expense AS (UPDATE expenses SET status='void',voided_by=$5,voided_at=now(),void_reason=$6,updated_at=now() WHERE benefit_id=$1 AND organization_id=$3 AND location_id=$4 AND status='active' AND EXISTS(SELECT 1 FROM saved)),
 event AS (INSERT INTO benefit_events(organization_id,location_id,entity_id,action,before_data,after_data,created_by) SELECT $3,$4,saved.id,'benefit.voided',to_jsonb(previous),to_jsonb(saved),$5 FROM previous,saved)
 SELECT id::text FROM saved`, id, orderID, s.OrganizationID, s.LocationID, s.UserID, reason).Scan(&saved)
	return benefitStorage(err)
}
func (r *Benefits) Totals(ctx context.Context, s scope, id string) (string, string, error) {
	var d, c string
	err := r.db(ctx).QueryRow(ctx, `SELECT COALESCE(sum(amount) FILTER(WHERE kind='discount'),0)::text,COALESCE(sum(amount) FILTER(WHERE kind='courtesy'),0)::text FROM order_benefits WHERE order_id=$1 AND organization_id=$2 AND location_id=$3 AND voided_at IS NULL`, id, s.OrganizationID, s.LocationID).Scan(&d, &c)
	return d, c, benefitStorage(err)
}
func (r *Benefits) Report(ctx context.Context, s scope, from, to string) (any, error) {
	var raw json.RawMessage
	err := r.db(ctx).QueryRow(ctx, `WITH entries AS (
 SELECT b.*,u.full_name AS cashier,COALESCE(au.full_name,'') AS authorized_by_name,COALESCE(vu.full_name,'') AS voided_by_name,
  o.code AS order_code,l.name AS location_name,(b.created_at AT TIME ZONE l.timezone)::date::text AS business_day,
  CASE WHEN bm.employee_id IS NOT NULL THEN 'staff' WHEN b.third_party_id IS NOT NULL OR bm.supplier_id IS NOT NULL THEN 'supplier' WHEN bm.customer_id IS NOT NULL THEN 'customer' ELSE '' END AS beneficiary_kind,
  COALESCE((SELECT sum(i.cost) FROM order_benefit_items i WHERE i.benefit_id=b.id),0) AS known_cost,
  (SELECT count(*) FROM order_benefit_items i WHERE i.benefit_id=b.id AND i.cost IS NULL) AS unknown_cost_lines,
  COALESCE((SELECT jsonb_agg(jsonb_build_object('name',i.name,'qty',i.qty::text,'amount',i.amount::text,'cost',i.cost::text)) FROM order_benefit_items i WHERE i.benefit_id=b.id),'[]'::jsonb) AS items
 FROM order_benefits b
 JOIN users u ON u.id=b.created_by
 LEFT JOIN users au ON au.id=b.authorized_by
 LEFT JOIN users vu ON vu.id=b.voided_by
 LEFT JOIN benefit_memberships bm ON bm.id=b.membership_id AND bm.organization_id=b.organization_id
 JOIN orders o ON o.id=b.order_id AND o.organization_id=b.organization_id
 JOIN locations l ON l.id=b.location_id AND l.organization_id=b.organization_id
 WHERE b.organization_id=$1 AND b.location_id=$2 AND (b.created_at AT TIME ZONE l.timezone)::date BETWEEN $3::date AND $4::date
 ), active_entries AS (SELECT * FROM entries WHERE voided_at IS NULL),
 courtesy_items AS (
  SELECT i.name,sum(i.qty) AS qty,sum(i.amount) AS amount,COALESCE(sum(i.cost),0) AS cost
  FROM active_entries e JOIN order_benefit_items i ON i.benefit_id=e.id AND i.organization_id=e.organization_id
  WHERE e.kind='courtesy' GROUP BY i.name
 )
 SELECT jsonb_build_object(
 'discounts',COALESCE((SELECT sum(amount) FROM active_entries WHERE kind='discount'),0)::text,
 'courtesies',COALESCE((SELECT sum(amount) FROM active_entries WHERE kind='courtesy'),0)::text,
 'knownCourtesyCost',COALESCE((SELECT sum(known_cost) FROM active_entries WHERE kind='courtesy'),0)::text,
 'unknownCostLines',COALESCE((SELECT sum(unknown_cost_lines) FROM active_entries WHERE kind='courtesy'),0),
 'voidedCount',COALESCE((SELECT count(*) FROM entries WHERE voided_at IS NOT NULL),0),
 'voidedAmount',COALESCE((SELECT sum(amount) FROM entries WHERE voided_at IS NOT NULL),0)::text,
 'byGroup',COALESCE((SELECT jsonb_agg(jsonb_build_object('group',group_name,'kind',kind,'count',cnt,'amount',amt::text,'cost',cst::text) ORDER BY amt DESC,group_name) FROM (
   SELECT COALESCE(NULLIF(group_name,''),'Cortesías') AS group_name,kind,count(*)::int AS cnt,sum(amount) AS amt,sum(known_cost) AS cst FROM active_entries GROUP BY 1,2
 ) g),'[]'::jsonb),
 'byBeneficiary',COALESCE((SELECT jsonb_agg(jsonb_build_object('beneficiary',beneficiary_name,'kind',beneficiary_kind,'group',group_name,'count',cnt,'amount',amt::text) ORDER BY amt DESC,beneficiary_name) FROM (
   SELECT beneficiary_name,beneficiary_kind,group_name,count(*)::int AS cnt,sum(amount) AS amt FROM active_entries WHERE kind='discount' GROUP BY 1,2,3
 ) b),'[]'::jsonb),
 'byCashier',COALESCE((SELECT jsonb_agg(jsonb_build_object('cashier',cashier,'count',cnt,'discounts',disc::text,'courtesies',cort::text,'cost',cst::text) ORDER BY (disc+cort) DESC,cashier) FROM (
   SELECT cashier,count(*)::int AS cnt,COALESCE(sum(amount) FILTER(WHERE kind='discount'),0) AS disc,COALESCE(sum(amount) FILTER(WHERE kind='courtesy'),0) AS cort,COALESCE(sum(known_cost) FILTER(WHERE kind='courtesy'),0) AS cst FROM active_entries GROUP BY 1
 ) c),'[]'::jsonb),
 'byLocation',COALESCE((SELECT jsonb_agg(jsonb_build_object('locationId',location_id,'locationName',location_name,'discounts',disc::text,'courtesies',cort::text,'cost',cst::text) ORDER BY location_name) FROM (
   SELECT location_id,location_name,COALESCE(sum(amount) FILTER(WHERE kind='discount'),0) AS disc,COALESCE(sum(amount) FILTER(WHERE kind='courtesy'),0) AS cort,COALESCE(sum(known_cost) FILTER(WHERE kind='courtesy'),0) AS cst FROM active_entries GROUP BY 1,2
 ) loc),'[]'::jsonb),
 'byDay',COALESCE((SELECT jsonb_agg(jsonb_build_object('day',business_day,'discounts',disc::text,'courtesies',cort::text,'cost',cst::text) ORDER BY business_day) FROM (
   SELECT business_day,COALESCE(sum(amount) FILTER(WHERE kind='discount'),0) AS disc,COALESCE(sum(amount) FILTER(WHERE kind='courtesy'),0) AS cort,COALESCE(sum(known_cost) FILTER(WHERE kind='courtesy'),0) AS cst FROM active_entries GROUP BY 1
 ) d),'[]'::jsonb),
 'topCourtesyProducts',COALESCE((SELECT jsonb_agg(jsonb_build_object('name',name,'qty',qty::text,'amount',amount::text,'cost',cost::text) ORDER BY amount DESC,qty DESC,name) FROM courtesy_items),'[]'::jsonb),
 'topReasons',COALESCE((SELECT jsonb_agg(jsonb_build_object('reason',reason,'count',cnt,'amount',amt::text,'cost',cst::text) ORDER BY amt DESC,reason) FROM (
   SELECT COALESCE(NULLIF(reason,''),'Sin motivo') AS reason,count(*)::int AS cnt,sum(amount) AS amt,sum(known_cost) AS cst FROM active_entries WHERE kind='courtesy' GROUP BY 1
 ) r),'[]'::jsonb),
 'entries',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'orderId',order_id,'orderCode',order_code,'locationName',location_name,'kind',kind,'group',group_name,'beneficiary',beneficiary_name,'beneficiaryKind',beneficiary_kind,'cashier',cashier,'reason',reason,'notes',notes,'credentialVerified',credential_verified,'amount',amount::text,'cost',known_cost::text,'unknownCostLines',unknown_cost_lines,'createdAt',created_at,'authorizedBy',authorized_by_name,'voided',voided_at IS NOT NULL,'voidedBy',voided_by_name,'voidedAt',COALESCE(to_char(voided_at,'YYYY-MM-DD"T"HH24:MI:SSOF'),''),'voidReason',void_reason,'items',items) ORDER BY created_at DESC) FROM entries),'[]'::jsonb))`, s.OrganizationID, s.LocationID, from, to).Scan(&raw)
	return raw, benefitStorage(err)
}
