package observability

import (
	"context"
	"errors"
	"fmt"
	"net"

	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/jackc/pgx/v5/pgconn"
)

// ErrorAttrs describes a technical failure for structured logs without query
// arguments, credentials or tenant data. Besides the Go type it classifies the
// cause (timeout, cancellation, network operation) so a log line stays useful
// without its raw message, which may carry URLs, tokens or personal data.
func ErrorAttrs(err error) []any {
	attrs := errorAttrs(err)
	// Use-case failures carry a fixed code (never the user-facing message).
	var failure *apperror.Error
	if errors.As(err, &failure) && failure.Code != "" {
		attrs = append(attrs, "error_code", failure.Code)
	}
	return attrs
}

func errorAttrs(err error) []any {
	var pgErr *pgconn.PgError
	if errors.As(err, &pgErr) {
		return []any{
			"error_type", "postgres",
			"sql_state", pgErr.Code,
			"severity", pgErr.Severity,
			"constraint", pgErr.ConstraintName,
			"table", pgErr.TableName,
			"column", pgErr.ColumnName,
		}
	}
	if err == nil {
		return []any{"error_type", "unknown"}
	}
	attrs := []any{"error_type", fmt.Sprintf("%T", err)}
	if kind := errorKind(err); kind != "" {
		attrs = append(attrs, "error_kind", kind)
	}
	return attrs
}

func errorKind(err error) string {
	switch {
	case errors.Is(err, context.DeadlineExceeded):
		return "timeout"
	case errors.Is(err, context.Canceled):
		return "canceled"
	}
	var connectErr *pgconn.ConnectError
	if errors.As(err, &connectErr) {
		return "database_connect"
	}
	var opErr *net.OpError
	if errors.As(err, &opErr) {
		if opErr.Timeout() {
			return "network_timeout"
		}
		// Op is a fixed verb such as "dial" or "read"; the address is omitted.
		return "network_" + opErr.Op
	}
	var dnsErr *net.DNSError
	if errors.As(err, &dnsErr) {
		return "dns"
	}
	var netErr net.Error
	if errors.As(err, &netErr) && netErr.Timeout() {
		return "network_timeout"
	}
	return ""
}
