-- Safe only before activity that cannot be represented in schema 000196.
DO $$
BEGIN
    IF EXISTS(SELECT 1 FROM delivery_partners WHERE verified_ruc IS NOT NULL)
        OR EXISTS(SELECT 1 FROM benefit_memberships WHERE third_party_id IS NOT NULL AND supplier_id IS NULL)
        OR EXISTS(SELECT 1 FROM third_party_types WHERE NOT is_system)
        OR EXISTS(SELECT 1 FROM third_parties WHERE created_by IS NOT NULL OR updated_by IS NOT NULL)
    THEN
        RAISE EXCEPTION 'Hay actividad del maestro. Exporta los datos y corrige hacia adelante o restaura una copia con un plan de reconciliación.';
    END IF;
END $$;

UPDATE roles SET permissions=array_remove(array_remove(array_remove(permissions,'third_parties.read'),'third_parties.manage'),'third_parties.classify'),
 menu_access=array_remove(menu_access,'empresas_externas')
WHERE system_key='administrator';

ALTER TABLE order_benefits DROP COLUMN third_party_id;
DROP TRIGGER benefit_supplier_identity ON benefit_memberships;
DROP FUNCTION sync_benefit_supplier_identity();
ALTER TABLE benefit_memberships DROP CONSTRAINT benefit_memberships_subject_check, DROP COLUMN third_party_id;
ALTER TABLE benefit_memberships ADD CONSTRAINT benefit_memberships_check CHECK(num_nonnulls(employee_id,supplier_id,customer_id)=1);

DROP TRIGGER third_party_verified_delivery_document ON third_parties;
DROP FUNCTION protect_verified_third_party_document();
DROP TRIGGER dispatch_offer_third_party ON delivery_dispatch_offers;
DROP FUNCTION ensure_dispatch_third_party();
DROP TRIGGER third_party_delivery_location ON locations;
DROP TRIGGER third_party_delivery_enabled ON organization_delivery_settings;
DROP TRIGGER third_party_delivery_partner ON delivery_partners;
DROP FUNCTION sync_third_party_delivery_scope();
DROP FUNCTION ensure_third_party_delivery(uuid,uuid);
DROP VIEW third_party_delivery_organizations;
ALTER TABLE delivery_partners DROP COLUMN verified_ruc;
DROP TABLE third_party_delivery_profiles;

DROP TRIGGER third_party_supplier_projection ON third_parties;
DROP FUNCTION project_supplier_identity();
DROP TRIGGER supplier_third_party ON suppliers;
DROP FUNCTION sync_supplier_third_party();
ALTER TABLE suppliers DROP COLUMN third_party_id;

DROP FUNCTION assign_third_party_system_type(uuid,uuid,text);
DROP TRIGGER organization_third_party_types ON organizations;
DROP FUNCTION seed_organization_third_party_types();
DROP FUNCTION seed_third_party_types(uuid);
DROP TABLE third_party_classifications;
DROP TABLE third_party_types;
DROP TABLE third_parties;
