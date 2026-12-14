CREATE TABLE third_parties (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id),
    country_code char(2) REFERENCES platform_countries(code),
    document_type text,
    document_number text,
    document_normalized text,
    name text NOT NULL CHECK (btrim(name) <> ''),
    trade_name text NOT NULL DEFAULT '',
    email text NOT NULL DEFAULT '',
    phone text NOT NULL DEFAULT '',
    active boolean NOT NULL DEFAULT true,
    migration_note text NOT NULL DEFAULT '',
    version bigint NOT NULL DEFAULT nextval('async_signal_revision_seq'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES users(id),
    updated_by uuid REFERENCES users(id),
    UNIQUE (id,organization_id),
    CHECK (num_nonnulls(document_type,document_number,document_normalized) IN (0,3)),
    CHECK (document_type IS NULL OR (country_code IS NOT NULL AND document_normalized <> ''))
);
CREATE UNIQUE INDEX third_parties_fiscal_idx ON third_parties(organization_id,country_code,document_type,document_normalized)
    WHERE document_normalized IS NOT NULL;
CREATE INDEX third_parties_list_idx ON third_parties(organization_id,lower(name),id);
CREATE INDEX third_parties_active_list_idx ON third_parties(organization_id,active,lower(name),id);

CREATE TABLE third_party_types (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    organization_id uuid NOT NULL REFERENCES organizations(id),
    code text NOT NULL CHECK (code ~ '^[A-Z0-9_]{1,80}$'),
    name text NOT NULL CHECK (length(btrim(name)) BETWEEN 1 AND 80),
    description text NOT NULL DEFAULT '',
    active boolean NOT NULL DEFAULT true,
    is_system boolean NOT NULL DEFAULT false,
    version bigint NOT NULL DEFAULT nextval('async_signal_revision_seq'),
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    created_by uuid REFERENCES users(id),
    updated_by uuid REFERENCES users(id),
    UNIQUE (id,organization_id), UNIQUE (organization_id,code),
    CHECK (CASE WHEN is_system THEN code IN ('PROVEEDOR','DELIVERY') AND active ELSE code NOT IN ('PROVEEDOR','DELIVERY') END)
);
CREATE UNIQUE INDEX third_party_types_name_idx ON third_party_types(organization_id,lower(regexp_replace(btrim(name),'[[:space:]]+',' ','g')));

CREATE TABLE third_party_classifications (
    organization_id uuid NOT NULL,
    third_party_id uuid NOT NULL,
    type_id uuid NOT NULL,
    active boolean NOT NULL DEFAULT true,
    assigned_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now(),
    updated_by uuid REFERENCES users(id),
    PRIMARY KEY (organization_id,third_party_id,type_id),
    FOREIGN KEY (third_party_id,organization_id) REFERENCES third_parties(id,organization_id),
    FOREIGN KEY (type_id,organization_id) REFERENCES third_party_types(id,organization_id)
);
CREATE INDEX third_party_classifications_type_idx ON third_party_classifications(organization_id,type_id,third_party_id) WHERE active;

CREATE FUNCTION seed_third_party_types(target uuid) RETURNS void LANGUAGE sql AS $$
    INSERT INTO third_party_types(organization_id,code,name,is_system)
    VALUES (target,'PROVEEDOR','Proveedor',true),(target,'DELIVERY','Delivery',true)
    ON CONFLICT (organization_id,code) DO NOTHING;
$$;
INSERT INTO third_party_types(organization_id,code,name,is_system)
SELECT o.id,v.code,v.name,true FROM organizations o
CROSS JOIN (VALUES ('PROVEEDOR','Proveedor'),('DELIVERY','Delivery')) AS v(code,name)
ON CONFLICT (organization_id,code) DO NOTHING;
CREATE FUNCTION seed_organization_third_party_types() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    PERFORM seed_third_party_types(NEW.id);
    RETURN NEW;
END $$;
CREATE TRIGGER organization_third_party_types AFTER INSERT ON organizations
FOR EACH ROW EXECUTE FUNCTION seed_organization_third_party_types();

CREATE FUNCTION assign_third_party_system_type(target_org uuid, target_party uuid, target_code text) RETURNS void LANGUAGE sql AS $$
    INSERT INTO third_party_classifications(organization_id,third_party_id,type_id)
    SELECT target_org,target_party,id FROM third_party_types
    WHERE organization_id=target_org AND code=target_code AND is_system
    ON CONFLICT (organization_id,third_party_id,type_id) DO UPDATE SET active=true,updated_at=now()
    WHERE NOT third_party_classifications.active;
$$;

ALTER TABLE suppliers ADD COLUMN third_party_id uuid,
    ADD FOREIGN KEY (third_party_id,organization_id) REFERENCES third_parties(id,organization_id),
    ADD UNIQUE (organization_id,third_party_id);

-- Compras solo validaba RUC de 11 dígitos. Un valor de otro formato u otro
-- país se conserva en la columna de origen hasta que se pueda verificar.
DO $$
DECLARE source record; identity_id uuid; verified boolean;
BEGIN
    FOR source IN SELECT s.*,o.country_code FROM suppliers s JOIN organizations o ON o.id=s.organization_id LOOP
        verified := COALESCE(source.country_code='PE' AND source.tax_id ~ '^[0-9]{11}$',false);
        INSERT INTO third_parties(organization_id,country_code,document_type,document_number,document_normalized,name,email,phone,active,migration_note)
        VALUES (source.organization_id,CASE WHEN verified THEN 'PE' END,CASE WHEN verified THEN 'RUC' END,
            CASE WHEN verified THEN source.tax_id END,CASE WHEN verified THEN source.tax_id END,
            COALESCE(NULLIF(btrim(source.name),''),'Proveedor pendiente de identificar'),COALESCE(source.email,''),COALESCE(source.phone,''),source.active,
            CASE WHEN verified THEN '' WHEN coalesce(btrim(source.tax_id),'')='' THEN 'supplier_without_document' ELSE 'supplier_document_unverified' END)
        RETURNING id INTO identity_id;
        UPDATE suppliers SET third_party_id=identity_id WHERE id=source.id;
    END LOOP;
END $$;
INSERT INTO third_party_classifications(organization_id,third_party_id,type_id)
SELECT s.organization_id,s.third_party_id,t.id FROM suppliers s
JOIN third_party_types t ON t.organization_id=s.organization_id AND t.code='PROVEEDOR';

-- Acepta instancias de Compras anteriores durante la expansión. Las columnas
-- antiguas quedan como proyección para lectores históricos y reversión.
CREATE FUNCTION sync_supplier_third_party() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE fiscal_country char(2); inherited third_parties%ROWTYPE;
BEGIN
    IF TG_OP='UPDATE' AND (pg_trigger_depth()>1 OR
       (NEW.name,NEW.tax_id,NEW.email,NEW.phone) IS NOT DISTINCT FROM (OLD.name,OLD.tax_id,OLD.email,OLD.phone)) THEN
        RETURN NEW;
    END IF;
    SELECT country_code INTO fiscal_country FROM organizations WHERE id=NEW.organization_id;
    IF NEW.third_party_id IS NULL THEN
        INSERT INTO third_parties(organization_id,country_code,document_type,document_number,document_normalized,name,email,phone)
        VALUES (NEW.organization_id,CASE WHEN fiscal_country='PE' THEN 'PE' END,
            CASE WHEN fiscal_country='PE' AND NEW.tax_id ~ '^[0-9]{11}$' THEN 'RUC' END,
            CASE WHEN fiscal_country='PE' AND NEW.tax_id ~ '^[0-9]{11}$' THEN NEW.tax_id END,
            CASE WHEN fiscal_country='PE' AND NEW.tax_id ~ '^[0-9]{11}$' THEN NEW.tax_id END,
            NEW.name,coalesce(NEW.email,''),coalesce(NEW.phone,''))
        ON CONFLICT (organization_id,country_code,document_type,document_normalized) WHERE document_normalized IS NOT NULL DO NOTHING
        RETURNING id INTO NEW.third_party_id;
        IF NEW.third_party_id IS NULL THEN
            SELECT id INTO NEW.third_party_id FROM third_parties WHERE organization_id=NEW.organization_id
                AND country_code='PE' AND document_type='RUC' AND document_normalized=NEW.tax_id;
        END IF;
    ELSIF TG_OP='UPDATE' THEN
        UPDATE third_parties SET name=NEW.name,email=coalesce(NEW.email,''),phone=coalesce(NEW.phone,''),
            country_code=CASE WHEN NEW.tax_id IS DISTINCT FROM OLD.tax_id AND fiscal_country='PE' THEN 'PE' ELSE country_code END,
            document_type=CASE WHEN NEW.tax_id IS NOT DISTINCT FROM OLD.tax_id THEN document_type WHEN fiscal_country='PE' AND NEW.tax_id ~ '^[0-9]{11}$' THEN 'RUC' END,
            document_number=CASE WHEN NEW.tax_id IS NOT DISTINCT FROM OLD.tax_id THEN document_number WHEN fiscal_country='PE' AND NEW.tax_id ~ '^[0-9]{11}$' THEN NEW.tax_id END,
            document_normalized=CASE WHEN NEW.tax_id IS NOT DISTINCT FROM OLD.tax_id THEN document_normalized WHEN fiscal_country='PE' AND NEW.tax_id ~ '^[0-9]{11}$' THEN NEW.tax_id END,
            version=nextval('async_signal_revision_seq'),updated_at=now()
        WHERE id=NEW.third_party_id AND organization_id=NEW.organization_id;
    END IF;
    SELECT * INTO inherited FROM third_parties WHERE id=NEW.third_party_id AND organization_id=NEW.organization_id FOR SHARE;
    IF NOT FOUND OR (TG_OP='INSERT' AND NOT inherited.active) THEN
        RAISE EXCEPTION 'La empresa externa no está disponible.' USING ERRCODE='23514';
    END IF;
    NEW.name := inherited.name;
    NEW.email := nullif(inherited.email,'');
    NEW.phone := nullif(inherited.phone,'');
    IF inherited.country_code='PE' AND inherited.document_type='RUC' THEN NEW.tax_id := inherited.document_number; END IF;
    PERFORM assign_third_party_system_type(NEW.organization_id,NEW.third_party_id,'PROVEEDOR');
    RETURN NEW;
END $$;
CREATE TRIGGER supplier_third_party BEFORE INSERT OR UPDATE OF name,tax_id,email,phone ON suppliers
FOR EACH ROW EXECUTE FUNCTION sync_supplier_third_party();
ALTER TABLE suppliers ALTER COLUMN third_party_id SET NOT NULL;

CREATE FUNCTION project_supplier_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF pg_trigger_depth()=1 THEN
        UPDATE suppliers SET name=NEW.name,email=nullif(NEW.email,''),phone=nullif(NEW.phone,''),
            tax_id=CASE WHEN NEW.country_code='PE' AND NEW.document_type='RUC' THEN NEW.document_number
                WHEN NEW.document_normalized IS NOT DISTINCT FROM OLD.document_normalized THEN tax_id END
        WHERE organization_id=NEW.organization_id AND third_party_id=NEW.id;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER third_party_supplier_projection AFTER UPDATE OF name,email,phone,document_normalized ON third_parties
FOR EACH ROW WHEN ((NEW.name,NEW.email,NEW.phone,NEW.document_normalized) IS DISTINCT FROM (OLD.name,OLD.email,OLD.phone,OLD.document_normalized))
EXECUTE FUNCTION project_supplier_identity();

-- Delivery Fudia es de Plataforma y no puede tener una FK a un solo tenant.
-- El puente es su perfil operativo para cada organización autorizada.
CREATE TABLE third_party_delivery_profiles (
    organization_id uuid NOT NULL,
    partner_id uuid NOT NULL REFERENCES delivery_partners(id) ON DELETE CASCADE,
    third_party_id uuid NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (organization_id,partner_id),
    FOREIGN KEY (third_party_id,organization_id) REFERENCES third_parties(id,organization_id)
);
CREATE INDEX third_party_delivery_profiles_identity_idx ON third_party_delivery_profiles(organization_id,third_party_id);
CREATE INDEX third_party_delivery_profiles_partner_idx ON third_party_delivery_profiles(partner_id,organization_id);

ALTER TABLE delivery_partners ADD COLUMN verified_ruc text CHECK (verified_ruc ~ '^[0-9]{11}$');
CREATE UNIQUE INDEX delivery_partners_verified_ruc_idx ON delivery_partners(verified_ruc) WHERE verified_ruc IS NOT NULL;

-- Since offers go to every active central, coverage is the enabled tenant
-- with a Peruvian fiscal profile. Old districts are historical only.
CREATE VIEW third_party_delivery_organizations AS
SELECT DISTINCT l.organization_id
FROM organization_delivery_settings settings
JOIN locations l ON l.organization_id=settings.organization_id AND l.active
JOIN organization_fiscal_profiles f ON f.id=l.fiscal_profile_id AND f.organization_id=l.organization_id
WHERE settings.enabled AND f.country_code='PE';

CREATE FUNCTION ensure_third_party_delivery(target_org uuid, target_partner uuid) RETURNS void LANGUAGE plpgsql AS $$
DECLARE identity_id uuid; current_party third_parties%ROWTYPE; central delivery_partners%ROWTYPE;
BEGIN
    PERFORM pg_advisory_xact_lock(hashtextextended('third_party_delivery:'||target_org::text||':'||target_partner::text,0));
    SELECT * INTO STRICT central FROM delivery_partners WHERE id=target_partner;
    SELECT t.* INTO current_party FROM third_parties t JOIN third_party_delivery_profiles d
        ON d.organization_id=t.organization_id AND d.third_party_id=t.id
    WHERE d.organization_id=target_org AND d.partner_id=target_partner FOR UPDATE OF t;

    IF central.verified_ruc IS NOT NULL THEN
        SELECT id INTO identity_id FROM third_parties WHERE organization_id=target_org
            AND country_code='PE' AND document_type='RUC' AND document_normalized=central.verified_ruc FOR SHARE;
    END IF;
    IF current_party.id IS NOT NULL THEN
        IF central.verified_ruc IS NOT NULL AND current_party.id IS DISTINCT FROM identity_id THEN
            IF current_party.document_normalized IS NULL AND current_party.updated_by IS NULL
                AND NOT EXISTS(SELECT 1 FROM suppliers s WHERE s.organization_id=target_org AND s.third_party_id=current_party.id)
                AND NOT EXISTS(SELECT 1 FROM benefit_memberships m WHERE m.organization_id=target_org AND m.third_party_id=current_party.id)
                AND NOT EXISTS(SELECT 1 FROM third_party_classifications c JOIN third_party_types t ON t.id=c.type_id AND t.organization_id=c.organization_id
                    WHERE c.organization_id=target_org AND c.third_party_id=current_party.id AND t.code<>'DELIVERY')
            THEN
                IF identity_id IS NULL THEN
                    BEGIN
                        UPDATE third_parties SET country_code='PE',document_type='RUC',document_number=central.verified_ruc,
                            document_normalized=central.verified_ruc,migration_note='',version=nextval('async_signal_revision_seq'),updated_at=now()
                        WHERE id=current_party.id AND organization_id=target_org;
                        RETURN;
                    EXCEPTION WHEN unique_violation THEN
                        SELECT id INTO STRICT identity_id FROM third_parties WHERE organization_id=target_org
                            AND country_code='PE' AND document_type='RUC' AND document_normalized=central.verified_ruc FOR SHARE;
                    END;
                END IF;
                PERFORM assign_third_party_system_type(target_org,identity_id,'DELIVERY');
                UPDATE third_party_delivery_profiles SET third_party_id=identity_id WHERE organization_id=target_org AND partner_id=target_partner;
                UPDATE third_parties SET active=false,migration_note='delivery_identity_archived',version=nextval('async_signal_revision_seq'),updated_at=now()
                    WHERE id=current_party.id AND organization_id=target_org;
            ELSE
                UPDATE third_parties SET migration_note='delivery_identity_conflict',version=nextval('async_signal_revision_seq'),updated_at=now()
                    WHERE id=current_party.id AND organization_id=target_org AND migration_note<>'delivery_identity_conflict';
            END IF;
        END IF;
        RETURN;
    END IF;

    IF identity_id IS NULL THEN
        INSERT INTO third_parties(organization_id,country_code,document_type,document_number,document_normalized,name,migration_note)
        VALUES(target_org,CASE WHEN central.verified_ruc IS NOT NULL THEN 'PE' END,
            CASE WHEN central.verified_ruc IS NOT NULL THEN 'RUC' END,central.verified_ruc,central.verified_ruc,central.name,
            CASE WHEN central.verified_ruc IS NULL THEN 'delivery_without_document' ELSE '' END)
        ON CONFLICT (organization_id,country_code,document_type,document_normalized) WHERE document_normalized IS NOT NULL DO NOTHING
        RETURNING id INTO identity_id;
        IF identity_id IS NULL THEN
            SELECT id INTO STRICT identity_id FROM third_parties WHERE organization_id=target_org
                AND country_code='PE' AND document_type='RUC' AND document_normalized=central.verified_ruc FOR SHARE;
        END IF;
    END IF;
    INSERT INTO third_party_delivery_profiles(organization_id,partner_id,third_party_id) VALUES(target_org,target_partner,identity_id);
    PERFORM assign_third_party_system_type(target_org,identity_id,'DELIVERY');
END $$;

SELECT ensure_third_party_delivery(organization_id,partner_id) FROM (
    SELECT t.organization_id,p.id AS partner_id FROM third_party_delivery_organizations t CROSS JOIN delivery_partners p
    UNION SELECT organization_id,accepted_partner_id FROM delivery_dispatches WHERE accepted_partner_id IS NOT NULL
    UNION SELECT organization_id,partner_id FROM delivery_dispatch_offers
    UNION SELECT organization_id,partner_id FROM delivery_failed_deliveries
) scoped ORDER BY organization_id,partner_id;

CREATE FUNCTION sync_third_party_delivery_scope() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE scoped record;
BEGIN
    IF TG_TABLE_NAME='delivery_partners' THEN
        FOR scoped IN
            SELECT organization_id FROM third_party_delivery_organizations
            UNION SELECT organization_id FROM third_party_delivery_profiles WHERE partner_id=NEW.id
            ORDER BY 1
        LOOP
            PERFORM ensure_third_party_delivery(scoped.organization_id,NEW.id);
            IF TG_OP='UPDATE' AND NEW.name IS DISTINCT FROM OLD.name THEN
                UPDATE third_parties SET name=NEW.name,version=nextval('async_signal_revision_seq'),updated_at=now()
                WHERE organization_id=scoped.organization_id AND updated_by IS NULL AND migration_note='delivery_without_document'
                    AND id=(SELECT third_party_id FROM third_party_delivery_profiles WHERE organization_id=scoped.organization_id AND partner_id=NEW.id);
            END IF;
            PERFORM emit_live_change(scoped.organization_id::text||'::catalog');
        END LOOP;
    ELSE
        IF EXISTS(SELECT 1 FROM third_party_delivery_organizations WHERE organization_id=NEW.organization_id) THEN
            FOR scoped IN SELECT id FROM delivery_partners ORDER BY id LOOP
                PERFORM ensure_third_party_delivery(NEW.organization_id,scoped.id);
            END LOOP;
        END IF;
        PERFORM emit_live_change(NEW.organization_id::text||'::catalog');
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER third_party_delivery_partner AFTER INSERT OR UPDATE OF verified_ruc,name,active ON delivery_partners
FOR EACH ROW EXECUTE FUNCTION sync_third_party_delivery_scope();
CREATE TRIGGER third_party_delivery_enabled AFTER INSERT OR UPDATE OF enabled ON organization_delivery_settings
FOR EACH ROW EXECUTE FUNCTION sync_third_party_delivery_scope();
CREATE TRIGGER third_party_delivery_location AFTER INSERT OR UPDATE OF fiscal_profile_id,active ON locations
FOR EACH ROW EXECUTE FUNCTION sync_third_party_delivery_scope();

CREATE FUNCTION ensure_dispatch_third_party() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NOT EXISTS(SELECT 1 FROM third_party_delivery_profiles WHERE organization_id=NEW.organization_id AND partner_id=NEW.partner_id) THEN
        PERFORM ensure_third_party_delivery(NEW.organization_id,NEW.partner_id);
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER dispatch_offer_third_party AFTER INSERT ON delivery_dispatch_offers
FOR EACH ROW EXECUTE FUNCTION ensure_dispatch_third_party();

CREATE FUNCTION protect_verified_third_party_document() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF (NEW.country_code,NEW.document_type,NEW.document_normalized) IS DISTINCT FROM (OLD.country_code,OLD.document_type,OLD.document_normalized)
        AND EXISTS(SELECT 1 FROM third_party_delivery_profiles d JOIN delivery_partners p ON p.id=d.partner_id
            WHERE d.organization_id=OLD.organization_id AND d.third_party_id=OLD.id AND p.verified_ruc IS NOT NULL
                AND OLD.country_code='PE' AND OLD.document_type='RUC' AND OLD.document_normalized=p.verified_ruc)
    THEN
        RAISE EXCEPTION 'El RUC de esta central debe conciliarse en Plataforma.'
            USING ERRCODE='23514',CONSTRAINT='third_parties_verified_delivery_document';
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER third_party_verified_delivery_document BEFORE UPDATE OF country_code,document_type,document_normalized ON third_parties
FOR EACH ROW EXECUTE FUNCTION protect_verified_third_party_document();

ALTER TABLE benefit_memberships ADD COLUMN third_party_id uuid,
    ADD FOREIGN KEY (third_party_id,organization_id) REFERENCES third_parties(id,organization_id),
    ADD UNIQUE (organization_id,third_party_id);
ALTER TABLE benefit_memberships DROP CONSTRAINT benefit_memberships_check;
ALTER TABLE benefit_memberships ADD CONSTRAINT benefit_memberships_subject_check
    CHECK (num_nonnulls(employee_id,COALESCE(third_party_id,supplier_id),customer_id)=1);
UPDATE benefit_memberships m SET third_party_id=s.third_party_id FROM suppliers s
WHERE m.organization_id=s.organization_id AND m.supplier_id=s.id;

CREATE FUNCTION sync_benefit_supplier_identity() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
    IF NEW.supplier_id IS NOT NULL THEN
        IF NEW.third_party_id IS NULL THEN
            SELECT third_party_id INTO NEW.third_party_id FROM suppliers WHERE id=NEW.supplier_id AND organization_id=NEW.organization_id;
        ELSIF NOT EXISTS (SELECT 1 FROM suppliers WHERE id=NEW.supplier_id AND organization_id=NEW.organization_id AND third_party_id=NEW.third_party_id) THEN
            RAISE EXCEPTION 'El proveedor y su identidad no coinciden.' USING ERRCODE='23514';
        END IF;
    END IF;
    RETURN NEW;
END $$;
CREATE TRIGGER benefit_supplier_identity BEFORE INSERT OR UPDATE OF supplier_id,third_party_id ON benefit_memberships
FOR EACH ROW EXECUTE FUNCTION sync_benefit_supplier_identity();

ALTER TABLE order_benefits ADD COLUMN third_party_id uuid,
    ADD FOREIGN KEY (third_party_id,organization_id) REFERENCES third_parties(id,organization_id);
CREATE INDEX order_benefits_third_party_idx ON order_benefits(organization_id,third_party_id) WHERE third_party_id IS NOT NULL;
UPDATE order_benefits b SET third_party_id=m.third_party_id FROM benefit_memberships m
WHERE b.organization_id=m.organization_id AND b.membership_id=m.id AND m.third_party_id IS NOT NULL;

CREATE TRIGGER third_parties_live AFTER INSERT OR UPDATE ON third_parties
FOR EACH ROW EXECUTE FUNCTION notify_live_change('catalog','org');
CREATE TRIGGER third_party_types_live AFTER INSERT OR UPDATE ON third_party_types
FOR EACH ROW EXECUTE FUNCTION notify_live_change('catalog','org');
CREATE TRIGGER third_party_classifications_live AFTER INSERT OR UPDATE ON third_party_classifications
FOR EACH ROW EXECUTE FUNCTION notify_live_change('catalog','org');
CREATE TRIGGER third_party_delivery_profiles_live AFTER INSERT OR UPDATE ON third_party_delivery_profiles
FOR EACH ROW EXECUTE FUNCTION notify_live_change('catalog','org');

UPDATE roles SET permissions=ARRAY(SELECT DISTINCT unnest(permissions||ARRAY['third_parties.read','third_parties.manage','third_parties.classify'])),
    menu_access=ARRAY(SELECT DISTINCT unnest(menu_access||ARRAY['empresas_externas'])) WHERE system_key='administrator';
