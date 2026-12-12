// acceptance-runtime is an explicit guard for the temporary cloud test image.
// It is not part of the production API Dockerfile.
package main

import (
	"context"
	"errors"
	"fmt"
	"net/url"
	"os"
	"time"

	"github.com/jackc/pgx/v5"
)

const acceptanceDatabase = "foods_acceptance_1212"

func databaseURL(raw, target string) (string, error) {
	if target != acceptanceDatabase {
		return "", errors.New("acceptance database guard rejected startup")
	}
	u, err := url.Parse(raw)
	if err != nil || (u.Scheme != "postgres" && u.Scheme != "postgresql") || u.Hostname() == "" {
		return "", errors.New("expected private PostgreSQL URI")
	}
	u.Path = "/" + target
	q := u.Query()
	q.Del("dbname")
	q.Del("database")
	u.RawQuery = q.Encode()
	result := u.String()
	cfg, err := pgx.ParseConfig(result)
	if err != nil || cfg.Database != target {
		return "", errors.New("unexpected parsed acceptance database")
	}
	return result, nil
}

func main() {
	if len(os.Args) < 2 || (os.Args[1] != "/app/foods-api" && os.Args[1] != "/app/foods-migrate" && os.Args[1] != "/app/cloud-api.test") {
		fmt.Fprintln(os.Stderr, "acceptance executable guard rejected startup")
		os.Exit(64)
	}
	uri, err := databaseURL(os.Getenv("DATABASE_URL"), os.Getenv("ACCEPTANCE_DATABASE"))
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(64)
	}
	ctx, cancel := context.WithTimeout(context.Background(), 20*time.Second)
	conn, err := pgx.Connect(ctx, uri)
	if err != nil {
		cancel()
		fmt.Fprintln(os.Stderr, "acceptance database connection failed")
		os.Exit(1)
	}
	var actual string
	err = conn.QueryRow(ctx, "SELECT current_database()").Scan(&actual)
	_ = conn.Close(ctx)
	cancel()
	if err != nil || actual != acceptanceDatabase {
		fmt.Fprintln(os.Stderr, "connected database is not the isolated acceptance database")
		os.Exit(64)
	}
	_ = os.Setenv("DATABASE_URL", uri)
	if err = runCommand(os.Args[1], os.Args[1:]); err != nil {
		fmt.Fprintln(os.Stderr, "acceptance process failed")
		os.Exit(1)
	}
}
