-- Ejecutar con psql antes de 000197. El informe usa conteos, sin RUC ni datos de contacto.
WITH suppliers_summary AS (
    SELECT s.organization_id,count(*) AS suppliers,
        count(*) FILTER(WHERE o.country_code='PE' AND s.tax_id ~ '^[0-9]{11}$') AS supported_documents,
        count(*) FILTER(WHERE NOT coalesce(o.country_code='PE' AND s.tax_id ~ '^[0-9]{11}$',false)) AS documents_for_review
    FROM suppliers s JOIN organizations o ON o.id=s.organization_id GROUP BY s.organization_id
), duplicate_documents AS (
    SELECT organization_id,count(*) AS fiscal_collisions FROM (
        SELECT s.organization_id,s.tax_id FROM suppliers s JOIN organizations o ON o.id=s.organization_id
        WHERE o.country_code='PE' AND s.tax_id ~ '^[0-9]{11}$'
        GROUP BY s.organization_id,s.tax_id HAVING count(*)>1
    ) duplicate GROUP BY organization_id
), scoped_partners AS (
    SELECT s.organization_id,p.id AS partner_id FROM organization_delivery_settings s
    JOIN locations l ON l.organization_id=s.organization_id AND l.active
    JOIN organization_fiscal_profiles f ON f.id=l.fiscal_profile_id AND f.organization_id=s.organization_id
    CROSS JOIN delivery_partners p WHERE s.enabled AND f.country_code='PE'
    UNION SELECT organization_id,accepted_partner_id FROM delivery_dispatches WHERE accepted_partner_id IS NOT NULL
    UNION SELECT organization_id,partner_id FROM delivery_dispatch_offers
    UNION SELECT organization_id,partner_id FROM delivery_failed_deliveries
), partner_summary AS (
    SELECT d.organization_id,count(*) AS delivery_partners_without_document,
        count(*) FILTER(WHERE EXISTS(SELECT 1 FROM suppliers s JOIN delivery_partners p ON p.id=d.partner_id
            WHERE s.organization_id=d.organization_id AND lower(btrim(s.name))=lower(btrim(p.name)))) AS unverified_name_matches
    FROM scoped_partners d GROUP BY d.organization_id
), purchase_summary AS (
    SELECT p.organization_id,count(*) AS purchase_orders,count(*) FILTER(WHERE s.id IS NULL) AS orphaned_orders
    FROM purchase_orders p LEFT JOIN suppliers s ON s.id=p.supplier_id AND s.organization_id=p.organization_id GROUP BY p.organization_id
), return_summary AS (
    SELECT r.organization_id,count(*) AS purchase_returns,count(*) FILTER(WHERE s.id IS NULL) AS orphaned_returns
    FROM purchase_returns r LEFT JOIN suppliers s ON s.id=r.supplier_id AND s.organization_id=r.organization_id GROUP BY r.organization_id
), delivery_summary AS (
    SELECT d.organization_id,count(*) AS assignments,count(*) FILTER(WHERE p.id IS NULL AND d.accepted_partner_id IS NOT NULL) AS orphaned_assignments
    FROM delivery_dispatches d LEFT JOIN delivery_partners p ON p.id=d.accepted_partner_id GROUP BY d.organization_id
), benefit_summary AS (
    SELECT b.organization_id,count(*) AS legacy_beneficiaries,count(*) FILTER(WHERE s.id IS NULL) AS orphaned_beneficiaries
    FROM benefit_memberships b LEFT JOIN suppliers s ON s.id=b.supplier_id AND s.organization_id=b.organization_id
    WHERE b.supplier_id IS NOT NULL GROUP BY b.organization_id
)
SELECT o.legal_name AS empresa,
    coalesce(s.suppliers,0) AS proveedores,coalesce(s.supported_documents,0) AS documentos_validos,
    coalesce(s.documents_for_review,0) AS documentos_por_revisar,coalesce(c.fiscal_collisions,0) AS colisiones_fiscales,
    coalesce(p.delivery_partners_without_document,0) AS centrales_sin_documento,coalesce(p.unverified_name_matches,0) AS coincidencias_de_nombre,
    coalesce(po.purchase_orders,0) AS ordenes_de_compra,coalesce(po.orphaned_orders,0) AS ordenes_huerfanas,
    coalesce(r.purchase_returns,0) AS devoluciones,coalesce(r.orphaned_returns,0) AS devoluciones_huerfanas,
    coalesce(d.assignments,0) AS despachos,coalesce(d.orphaned_assignments,0) AS despachos_huerfanos,
    coalesce(b.legacy_beneficiaries,0) AS beneficiarios_empresariales,coalesce(b.orphaned_beneficiaries,0) AS beneficiarios_huerfanos
FROM organizations o LEFT JOIN suppliers_summary s ON s.organization_id=o.id
LEFT JOIN duplicate_documents c ON c.organization_id=o.id LEFT JOIN partner_summary p ON p.organization_id=o.id
LEFT JOIN purchase_summary po ON po.organization_id=o.id LEFT JOIN return_summary r ON r.organization_id=o.id
LEFT JOIN delivery_summary d ON d.organization_id=o.id LEFT JOIN benefit_summary b ON b.organization_id=o.id
ORDER BY o.legal_name,o.id;
