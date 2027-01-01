CREATE TABLE account_password_links (
  user_id uuid PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
  token_hash bytea NOT NULL UNIQUE CHECK (octet_length(token_hash) = 32),
  created_at timestamptz NOT NULL DEFAULT now(),
  expires_at timestamptz NOT NULL
);

CREATE INDEX users_login_email_idx ON users (lower(email)) WHERE active;

CREATE FUNCTION invalidate_account_password_link() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  DELETE FROM account_password_links WHERE user_id = NEW.id;
  RETURN NEW;
END;
$$;

CREATE TRIGGER invalidate_account_password_link
AFTER UPDATE OF email, password_hash, active ON users
FOR EACH ROW WHEN (
  OLD.email IS DISTINCT FROM NEW.email OR
  OLD.password_hash IS DISTINCT FROM NEW.password_hash OR
  OLD.active IS DISTINCT FROM NEW.active
) EXECUTE FUNCTION invalidate_account_password_link();
