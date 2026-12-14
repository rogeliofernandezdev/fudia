ALTER TABLE order_benefits ADD COLUMN cash_shift_id uuid;
ALTER TABLE order_benefits ADD CONSTRAINT order_benefits_cash_shift_fk
 FOREIGN KEY(cash_shift_id,organization_id,location_id) REFERENCES cash_shifts(id,organization_id,location_id);
CREATE INDEX order_benefits_cash_shift_idx ON order_benefits(organization_id,location_id,cash_shift_id,created_at);
ALTER TABLE expenses ADD COLUMN benefit_id uuid;
ALTER TABLE order_benefits ADD CONSTRAINT order_benefits_scope_uq UNIQUE(id,organization_id,location_id);
ALTER TABLE expenses ADD CONSTRAINT expenses_benefit_fk
 FOREIGN KEY(benefit_id,organization_id,location_id) REFERENCES order_benefits(id,organization_id,location_id);
CREATE UNIQUE INDEX expenses_benefit_uq ON expenses(benefit_id) WHERE benefit_id IS NOT NULL;
ALTER TABLE expenses ALTER COLUMN payment_method DROP NOT NULL;
ALTER TABLE expenses ADD CONSTRAINT expenses_payment_origin_check CHECK (
 (benefit_id IS NULL AND payment_method IS NOT NULL) OR
 (benefit_id IS NOT NULL AND payment_method IS NULL AND cash_shift_id IS NULL)
);
-- Historical attribution cannot be inferred from a payment: a full courtesy has none.
-- Existing rows and closed snapshots remain unchanged.
CREATE TRIGGER order_benefits_cash_live AFTER INSERT OR UPDATE ON order_benefits
 FOR EACH ROW EXECUTE FUNCTION notify_live_change('cash','row');

-- Reuse only the preparation costs already captured with each benefit.
-- Never use today's recipe price or infer a cash payment for an old courtesy.
INSERT INTO expense_categories(organization_id,name)
SELECT DISTINCT b.organization_id,'Cortesías' FROM order_benefits b
JOIN order_benefit_items i ON i.benefit_id=b.id AND i.organization_id=b.organization_id
WHERE b.kind='courtesy' AND i.cost>0
ON CONFLICT (organization_id,lower(name)) DO NOTHING;
INSERT INTO expenses(organization_id,location_id,category_id,business_date,description,amount,payment_method,reference,notes,created_by,benefit_id,status,voided_by,voided_at,void_reason,created_at)
SELECT b.organization_id,b.location_id,c.id,(b.created_at AT TIME ZONE l.timezone)::date,
 left('Cortesía: '||string_agg(i.name,', ' ORDER BY i.name),180),round(sum(i.cost),2),NULL,o.code,
 'Costo histórico de preparación; sin salida de efectivo.'||CASE WHEN count(*) FILTER(WHERE i.cost IS NULL)>0 THEN ' Costo parcial: hay productos sin costo histórico.' ELSE '' END,
 b.created_by,b.id,CASE WHEN b.voided_at IS NULL THEN 'active' ELSE 'void' END,b.voided_by,b.voided_at,b.void_reason,b.created_at
FROM order_benefits b JOIN order_benefit_items i ON i.benefit_id=b.id AND i.organization_id=b.organization_id
JOIN expense_categories c ON c.organization_id=b.organization_id AND lower(c.name)=lower('Cortesías')
JOIN locations l ON l.id=b.location_id AND l.organization_id=b.organization_id
JOIN orders o ON o.id=b.order_id AND o.organization_id=b.organization_id AND o.location_id=b.location_id
WHERE b.kind='courtesy'
GROUP BY b.id,c.id,l.timezone,o.code HAVING round(sum(i.cost),2)>0;
