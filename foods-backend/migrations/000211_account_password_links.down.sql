DROP TRIGGER invalidate_account_password_link ON users;
DROP FUNCTION invalidate_account_password_link();
DROP INDEX users_login_email_idx;
DROP TABLE account_password_links;
