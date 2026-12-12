DROP TRIGGER IF EXISTS organization_profile_live ON organizations;
DROP FUNCTION IF EXISTS notify_organization_profile_live();
DROP TRIGGER IF EXISTS organization_subscriptions_live ON organization_subscriptions;
DROP TRIGGER IF EXISTS organization_menu_images_live ON organization_menu_images;
DROP TRIGGER IF EXISTS product_images_live ON product_images;
DROP TRIGGER IF EXISTS fiscal_documents_live ON fiscal_documents;
DROP TRIGGER IF EXISTS pay_pairing_codes_live ON pay_pairing_codes;
DROP TRIGGER IF EXISTS pay_devices_live ON pay_devices;
