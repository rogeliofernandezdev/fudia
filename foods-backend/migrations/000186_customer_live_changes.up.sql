-- Customers are company-wide. Publish only the company and technical topic;
-- each subscribed DTO is rebuilt through the user's authorized API route.
CREATE TRIGGER customers_live AFTER INSERT OR UPDATE OR DELETE ON customers
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('customers', 'org');
CREATE TRIGGER customer_addresses_live AFTER INSERT OR UPDATE OR DELETE ON customer_addresses
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('customers', 'org');
CREATE TRIGGER customer_marketing_consents_live AFTER INSERT OR UPDATE OR DELETE ON customer_marketing_consents
  FOR EACH ROW EXECUTE FUNCTION notify_live_change('customers', 'org');
