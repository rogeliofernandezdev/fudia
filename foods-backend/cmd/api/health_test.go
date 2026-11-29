package main

import (
	"context"
	"errors"
	"net/http"
	"net/http/httptest"
	"strings"
	"testing"
	"time"
)

type pingFunc func(context.Context) error

func (f pingFunc) Ping(ctx context.Context) error { return f(ctx) }

func TestReadinessUsesBoundedDatabaseProbe(t *testing.T) {
	for _, failed := range []bool{false, true} {
		mux := http.NewServeMux()
		registerHealth(mux, context.Background(), pingFunc(func(ctx context.Context) error {
			deadline, ok := ctx.Deadline()
			if !ok || time.Until(deadline) > 2*time.Second {
				t.Error("unbounded probe")
			}
			if failed {
				return errors.New("postgres://private:secret@database")
			}
			return nil
		}))
		for _, path := range []string{"/health", "/health/live", "/health/ready"} {
			w := httptest.NewRecorder()
			mux.ServeHTTP(w, httptest.NewRequest("GET", path, nil))
			want := 200
			if failed && path == "/health/ready" {
				want = 503
			}
			if w.Code != want || strings.Contains(w.Body.String(), "secret") {
				t.Fatalf("%s: %d %s", path, w.Code, w.Body.String())
			}
		}
	}
}

func TestReadinessRejectsShutdownWithoutDatabaseAccess(t *testing.T) {
	ctx, cancel := context.WithCancel(context.Background())
	cancel()
	w := httptest.NewRecorder()
	readiness(ctx, pingFunc(func(context.Context) error { t.Fatal("probe after shutdown"); return nil }))(w, httptest.NewRequest("GET", "/health/ready", nil))
	if w.Code != 503 {
		t.Fatalf("status=%d", w.Code)
	}
}
