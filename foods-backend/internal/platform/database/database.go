package database

import (
	"context"
	"errors"
	"fmt"
	"github.com/foods-platform/foods-backend/internal/platform/observability"
	"os"
	"strconv"
	"time"

	"github.com/jackc/pgx/v5/pgxpool"
)

// SessionTimeouts are PostgreSQL limits applied to every pooled connection as
// runtime parameters. Zero disables a limit (PostgreSQL semantics).
type SessionTimeouts struct {
	Statement         time.Duration
	Lock              time.Duration
	IdleInTransaction time.Duration
}

// APISessionTimeouts bound request work: statement_timeout equals the HTTP
// request deadline, lock waits fail before it, and an abandoned transaction
// releases its locks after a minute.
var APISessionTimeouts = SessionTimeouts{Statement: 30 * time.Second, Lock: 15 * time.Second, IdleInTransaction: 60 * time.Second}

// MaintenanceSessionTimeouts keep the previous unbounded behaviour for DDL
// (cmd/migrate). Commands opt in explicitly and may still read the env vars.
var MaintenanceSessionTimeouts = SessionTimeouts{}

// Open creates the API pool with APISessionTimeouts, overridable by
// DATABASE_STATEMENT_TIMEOUT, DATABASE_LOCK_TIMEOUT and
// DATABASE_IDLE_IN_TRANSACTION_TIMEOUT (Go durations, "0" disables).
func Open(ctx context.Context) (*pgxpool.Pool, error) {
	return OpenWith(ctx, APISessionTimeouts)
}

// OpenWith creates a pool whose connections start with the given timeouts
// (after the DATABASE_*_TIMEOUT overrides). A value already present in
// DATABASE_URL (runtime parameter) wins over both.
func OpenWith(ctx context.Context, defaults SessionTimeouts) (*pgxpool.Pool, error) {
	return open(ctx, defaults, nil)
}

// OpenWithRuntimeParams applies application-specific settings to every connection.
func OpenWithRuntimeParams(ctx context.Context, params map[string]string) (*pgxpool.Pool, error) {
	return open(ctx, APISessionTimeouts, params)
}

func open(ctx context.Context, defaults SessionTimeouts, params map[string]string) (*pgxpool.Pool, error) {
	url := os.Getenv("DATABASE_URL")
	if url == "" {
		return nil, errors.New("DATABASE_URL is required")
	}
	config, err := pgxpool.ParseConfig(url)
	if err != nil {
		return nil, fmt.Errorf("parse database configuration: %w", err)
	}
	timeouts, err := TimeoutsFromEnv(defaults, os.Getenv)
	if err != nil {
		return nil, err
	}
	ApplySessionTimeouts(config.ConnConfig.RuntimeParams, timeouts)
	for key, value := range params {
		config.ConnConfig.RuntimeParams[key] = value
	}
	max := int32(12)
	if raw := os.Getenv("DATABASE_MAX_CONNS"); raw != "" {
		if n, e := strconv.Atoi(raw); e == nil && n > 0 {
			max = int32(n)
		}
	}
	config.MaxConns = max
	config.MinConns = 1
	config.MaxConnLifetime = 30 * time.Minute
	config.MaxConnIdleTime = 5 * time.Minute
	config.HealthCheckPeriod = 30 * time.Second
	if config.ConnConfig.ConnectTimeout == 0 {
		config.ConnConfig.ConnectTimeout = 5 * time.Second
	}
	// Aggregate request work even without an exporter. The tracer opens spans
	// only when OpenTelemetry is configured and a request trace exists.
	config.ConnConfig.Tracer = queryTracer{tracer: observability.Tracer()}
	pool, err := pgxpool.NewWithConfig(ctx, config)
	if err != nil {
		return nil, fmt.Errorf("create database pool: %w", err)
	}
	pingCtx, cancel := context.WithTimeout(ctx, 8*time.Second)
	defer cancel()
	if err = pool.Ping(pingCtx); err != nil {
		pool.Close()
		return nil, fmt.Errorf("connect database: %w", err)
	}
	return pool, nil
}

// TimeoutsFromEnv applies the DATABASE_*_TIMEOUT overrides to defaults.
func TimeoutsFromEnv(defaults SessionTimeouts, getenv func(string) string) (SessionTimeouts, error) {
	out := defaults
	for _, item := range []struct {
		name  string
		value *time.Duration
	}{
		{"DATABASE_STATEMENT_TIMEOUT", &out.Statement},
		{"DATABASE_LOCK_TIMEOUT", &out.Lock},
		{"DATABASE_IDLE_IN_TRANSACTION_TIMEOUT", &out.IdleInTransaction},
	} {
		raw := getenv(item.name)
		if raw == "" {
			continue
		}
		if raw == "0" {
			*item.value = 0
			continue
		}
		d, err := time.ParseDuration(raw)
		if err != nil || d < 0 {
			return out, fmt.Errorf("%s must be a non-negative duration such as 30s", item.name)
		}
		*item.value = d
	}
	return out, nil
}

// ApplySessionTimeouts writes the limits as runtime parameters in
// milliseconds without overriding values configured in the connection URL.
func ApplySessionTimeouts(params map[string]string, t SessionTimeouts) {
	set := func(name string, d time.Duration) {
		if _, configured := params[name]; configured {
			return
		}
		params[name] = strconv.FormatInt(d.Milliseconds(), 10)
	}
	set("statement_timeout", t.Statement)
	set("lock_timeout", t.Lock)
	set("idle_in_transaction_session_timeout", t.IdleInTransaction)
}

// StatementTimeoutSQL returns the statement that raises (or lowers) the
// statement timeout for the current transaction only, for heavy reports:
// tx.Exec(ctx, database.StatementTimeoutSQL(2*time.Minute)). It never
// outlives the transaction.
func StatementTimeoutSQL(d time.Duration) string {
	return fmt.Sprintf("SET LOCAL statement_timeout = %d", d.Milliseconds())
}
