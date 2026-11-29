-- Authenticated service operations have no human user; NULL is one distinct
-- actor scope because operation_requests_scope_key uses NULLS NOT DISTINCT.
ALTER TABLE operation_requests ALTER COLUMN user_id DROP NOT NULL;
