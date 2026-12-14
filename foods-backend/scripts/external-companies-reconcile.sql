-- Ejecutar con psql después de 000197. Conservar evidencia agregada y comparar con el diagnóstico previo.
WITH third_party_summary AS (
    SELECT organization_id,count(*) AS identities,count(*) FILTER(WHERE migration_note <> '') AS pending_review,
        count(*) FILTER(WHERE migration_note='delivery_identity_conflict') AS conflicts
    FROM third_parties GROUP BY organization_id
), classification_summary AS (
    SELECT organization_id,count(*) FILTER(WHERE active) AS associations
    FROM third_party_classifications GROUP BY organization_id
), supplier_summary AS (
    SELECT s.organization_id,count(*) AS suppliers,count(*) FILTER(WHERE NOT EXISTS(
        SELECT 1 FROM third_party_classifications c JOIN third_party_types t ON t.organization_id=c.organization_id AND t.id=c.type_id
        WHERE c.organization_id=s.organization_id AND c.third_party_id=s.third_party_id AND c.active AND t.code='PROVEEDOR')) AS missing_classification
    FROM suppliers s GROUP BY s.organization_id
), delivery_summary AS (
    SELECT p.organization_id,count(*) AS profiles,count(*) FILTER(WHERE NOT EXISTS(
        SELECT 1 FROM third_party_classifications c JOIN third_party_types t ON t.organization_id=c.organization_id AND t.id=c.type_id
        WHERE c.organization_id=p.organization_id AND c.third_party_id=p.third_party_id AND c.active AND t.code='DELIVERY')) AS missing_classification
    FROM third_party_delivery_profiles p GROUP BY p.organization_id
), benefit_summary AS (
    SELECT organization_id,count(*) FILTER(WHERE supplier_id IS NOT NULL) AS legacy_memberships,
        count(*) FILTER(WHERE supplier_id IS NOT NULL AND third_party_id IS NULL) AS missing_identities
    FROM benefit_memberships GROUP BY organization_id
), history_summary AS (
    SELECT b.organization_id,count(*) FILTER(WHERE m.supplier_id IS NOT NULL AND b.third_party_id IS NULL) AS missing_snapshot_links
    FROM order_benefits b JOIN benefit_memberships m ON m.organization_id=b.organization_id AND m.id=b.membership_id
    GROUP BY b.organization_id
)
SELECT o.legal_name AS empresa,
    coalesce(t.identities,0) AS identidades,coalesce(t.pending_review,0) AS pendientes,coalesce(t.conflicts,0) AS conflictos,
    coalesce(c.associations,0) AS clasificaciones_asignadas,
    coalesce(s.suppliers,0) AS proveedores,coalesce(s.missing_classification,0) AS proveedores_sin_clasificacion,
    coalesce(d.profiles,0) AS perfiles_delivery,coalesce(d.missing_classification,0) AS perfiles_delivery_sin_clasificacion,
    coalesce(b.legacy_memberships,0) AS beneficiarios_previos,coalesce(b.missing_identities,0) AS beneficiarios_sin_identidad,
    coalesce(h.missing_snapshot_links,0) AS historial_sin_identidad
FROM organizations o LEFT JOIN third_party_summary t ON t.organization_id=o.id
LEFT JOIN classification_summary c ON c.organization_id=o.id LEFT JOIN supplier_summary s ON s.organization_id=o.id
LEFT JOIN delivery_summary d ON d.organization_id=o.id LEFT JOIN benefit_summary b ON b.organization_id=o.id
LEFT JOIN history_summary h ON h.organization_id=o.id
ORDER BY o.legal_name,o.id;
