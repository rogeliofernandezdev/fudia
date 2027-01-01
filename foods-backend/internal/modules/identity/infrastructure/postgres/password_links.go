package postgres

import (
	"context"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/identity/application"
	"github.com/foods-platform/foods-backend/internal/modules/identity/contracts"
	"github.com/foods-platform/foods-backend/internal/platform/database"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

var _ application.PasswordLinkRepository = (*SessionRepository)(nil)

func (r *SessionRepository) LockPasswordLinkAccounts(ctx context.Context, email string) ([]application.PasswordLinkAccount, error) {
	rows, err := database.ExecutorFor(ctx, r.db).Query(ctx, `
		SELECT u.id, u.full_name, u.email, o.trade_name, u.password_hash = $2
		FROM users u JOIN organizations o ON o.id = u.organization_id
		WHERE lower(u.email) = $1 AND u.active AND o.active AND NOT u.platform_admin
		ORDER BY u.id FOR UPDATE OF u
	`, email, contracts.PendingPasswordHash)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	var accounts []application.PasswordLinkAccount
	for rows.Next() {
		var account application.PasswordLinkAccount
		if err = rows.Scan(&account.UserID, &account.Name, &account.Email, &account.Organization, &account.Activation); err != nil {
			return nil, err
		}
		accounts = append(accounts, account)
	}
	return accounts, rows.Err()
}

func (r *SessionRepository) PutPasswordLink(ctx context.Context, userID string, hash []byte, expiresAt time.Time) (bool, error) {
	tag, err := database.ExecutorFor(ctx, r.db).Exec(ctx, `
		INSERT INTO account_password_links(user_id, token_hash, expires_at)
		VALUES ($1, $2, $3)
		ON CONFLICT (user_id) DO UPDATE
		SET token_hash = EXCLUDED.token_hash, expires_at = EXCLUDED.expires_at, created_at = now()
		WHERE account_password_links.created_at <= now() - interval '2 minutes'
	`, userID, hash, expiresAt)
	return tag.RowsAffected() == 1, err
}

func (r *SessionRepository) LockPasswordLinkUser(ctx context.Context, hash []byte) (requestscope.Scope, error) {
	var scope requestscope.Scope
	err := database.ExecutorFor(ctx, r.db).QueryRow(ctx, `
		SELECT u.id, u.organization_id
		FROM account_password_links link
		JOIN users u ON u.id = link.user_id
		JOIN organizations o ON o.id = u.organization_id
		WHERE link.token_hash = $1 AND link.expires_at > clock_timestamp()
		  AND u.active AND o.active AND NOT u.platform_admin
		FOR UPDATE OF u
	`, hash).Scan(&scope.UserID, &scope.OrganizationID)
	return scope, translate(err)
}

func (r *SessionRepository) ConsumePasswordLink(ctx context.Context, scope requestscope.Scope, tokenHash []byte, passwordHash string) (bool, error) {
	// Recheck the link after acquiring the user lock: a concurrent password or
	// email change, link renewal or confirmation may have invalidated it.
	var changed bool
	err := database.ExecutorFor(ctx, r.db).QueryRow(ctx, `
		WITH updated AS (
			UPDATE users u SET password_hash = $4, updated_at = now()
			FROM account_password_links link, organizations o
			WHERE u.id = $1 AND u.organization_id = $2
			  AND link.user_id = u.id AND link.token_hash = $3 AND link.expires_at > clock_timestamp()
			  AND u.active AND NOT u.platform_admin AND o.id = u.organization_id AND o.active
			RETURNING u.id
		), revoked AS (
			UPDATE sessions SET revoked_at = now()
			WHERE user_id IN (SELECT id FROM updated) AND revoked_at IS NULL
		)
		SELECT EXISTS (SELECT 1 FROM updated)
	`, scope.UserID, scope.OrganizationID, tokenHash, passwordHash).Scan(&changed)
	return changed, err
}
