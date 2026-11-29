package main

import (
	"context"
	"io"
	"log/slog"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

type recordedShutdown struct {
	called chan time.Time
}

func (s recordedShutdown) Shutdown(context.Context) error {
	s.called <- time.Now()
	return nil
}

// After SIGTERM readiness answers 503 at once, but the server keeps accepting
// requests for the drain delay before Shutdown starts.
func TestTerminationFlipsReadinessThenDrainsBeforeShutdown(t *testing.T) {
	lifetime, terminate := context.WithCancel(context.Background())
	mux := http.NewServeMux()
	registerHealth(mux, lifetime, pingFunc(func(context.Context) error { return nil }))
	probe := func() int {
		w := httptest.NewRecorder()
		mux.ServeHTTP(w, httptest.NewRequest(http.MethodGet, "/health/ready", nil))
		return w.Code
	}
	if code := probe(); code != http.StatusOK {
		t.Fatalf("ready before termination: %d", code)
	}
	server := recordedShutdown{called: make(chan time.Time, 1)}
	drain := 150 * time.Millisecond
	logger := slog.New(slog.NewTextHandler(io.Discard, nil))
	terminate()
	started := time.Now()
	go drainAndShutdown(server, drain, time.Second, logger)
	if code := probe(); code != http.StatusServiceUnavailable {
		t.Fatalf("readiness during drain: %d", code)
	}
	live := httptest.NewRecorder()
	mux.ServeHTTP(live, httptest.NewRequest(http.MethodGet, "/health/live", nil))
	if live.Code != http.StatusOK {
		t.Fatalf("liveness must stay 200 while draining: %d", live.Code)
	}
	select {
	case at := <-server.called:
		if at.Sub(started) < drain {
			t.Fatalf("shutdown after %s, before the %s drain", at.Sub(started), drain)
		}
	case <-time.After(3 * time.Second):
		t.Fatal("shutdown never started")
	}
}

func TestShutdownDrainDelayStaysWithinCloudRunGrace(t *testing.T) {
	for raw, want := range map[string]time.Duration{
		"":    defaultShutdownDrain,
		"0":   0,
		"5":   5 * time.Second,
		"-1":  defaultShutdownDrain,
		"31":  defaultShutdownDrain,
		"abc": defaultShutdownDrain,
	} {
		t.Setenv("SHUTDOWN_DRAIN_SECONDS", raw)
		if got := shutdownDrainDelay(); got != want {
			t.Fatalf("%q: got %s want %s", raw, got, want)
		}
	}
	// Cloud Run kills the container 10 s after SIGTERM.
	if defaultShutdownDrain+shutdownTimeout >= 10*time.Second {
		t.Fatalf("default drain %s + timeout %s exceed the Cloud Run grace", defaultShutdownDrain, shutdownTimeout)
	}
}
