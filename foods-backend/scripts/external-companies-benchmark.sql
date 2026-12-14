-- Ejecutar en PostgreSQL local, en una base desechable con sufijo _test.
DO $$
BEGIN
    IF right(current_database(),5) <> '_test' OR inet_server_addr() IS NULL
        OR NOT (inet_server_addr() <<= '127.0.0.0/8'::cidr OR inet_server_addr() = '::1'::inet) THEN
        RAISE EXCEPTION 'Usa una base desechable local con sufijo _test.';
    END IF;
END $$;
BEGIN;
SET LOCAL statement_timeout='60s';
INSERT INTO organizations(legal_name,trade_name,tax_id)
SELECT 'Directorio sintético '||n,'Directorio sintético '||n,(90000000000+n)::text FROM generate_series(1,100) n;
INSERT INTO third_parties(organization_id,country_code,document_type,document_number,document_normalized,name)
SELECT o.id,'PE','RUC',lpad(n::text,11,'0'),lpad(n::text,11,'0'),'Empresa de prueba '||n
FROM organizations o CROSS JOIN generate_series(1,100) n WHERE o.tax_id BETWEEN '90000000001' AND '90000000100';
INSERT INTO third_party_classifications(organization_id,third_party_id,type_id)
SELECT p.organization_id,p.id,t.id FROM third_parties p JOIN organizations o ON o.id=p.organization_id
JOIN third_party_types t ON t.organization_id=p.organization_id
WHERE o.tax_id BETWEEN '90000000001' AND '90000000100';
ANALYZE third_parties;
ANALYZE third_party_types;
ANALYZE third_party_classifications;
SELECT id AS org FROM organizations WHERE tax_id='90000000001' \gset
SELECT id AS kind FROM third_party_types WHERE organization_id=:'org' AND code='DELIVERY' \gset
SELECT count(*) AS companies FROM third_parties p JOIN organizations o ON o.id=p.organization_id WHERE o.tax_id BETWEEN '90000000001' AND '90000000100';
SELECT count(*) AS classifications FROM third_party_classifications p JOIN organizations o ON o.id=p.organization_id WHERE o.tax_id BETWEEN '90000000001' AND '90000000100';
EXPLAIN (ANALYZE,BUFFERS)
SELECT id,name FROM third_parties WHERE organization_id=:'org' ORDER BY lower(name),id LIMIT 20 OFFSET 20;
EXPLAIN (ANALYZE,BUFFERS)
SELECT id, name FROM third_parties WHERE organization_id=:'org' AND country_code='PE' AND document_type='RUC' AND document_normalized='00000000040';
EXPLAIN (ANALYZE,BUFFERS)
SELECT t.id,t.name FROM third_parties t WHERE t.organization_id=:'org' AND EXISTS(
SELECT 1 FROM third_party_classifications c WHERE c.organization_id=t.organization_id AND c.third_party_id=t.id AND c.type_id=:'kind' AND c.active
) ORDER BY lower(t.name),t.id LIMIT 20;
EXPLAIN (ANALYZE,BUFFERS)
SELECT t.id,t.name FROM third_parties t WHERE t.organization_id=:'org' AND t.active AND t.name ILIKE '%20%'
AND EXISTS(SELECT 1 FROM third_party_classifications c WHERE c.organization_id=t.organization_id AND c.third_party_id=t.id AND c.type_id=:'kind' AND c.active)
ORDER BY lower(t.name),t.id LIMIT 20;
ROLLBACK;
