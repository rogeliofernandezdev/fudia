package main

import (
	"context"
	"encoding/json"
	"testing"

	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
)

func TestFilterWebChatSignalsDropsAdminOnlySignals(t *testing.T) {
	var forwarded []asyncsignals.Signal
	sender := filterWebChatSignals(asyncsignals.SenderFunc(func(_ context.Context, signals []asyncsignals.Signal) error {
		forwarded = append(forwarded, signals...)
		return nil
	}))
	adminOnly := []asyncsignals.Signal{
		{ID: "1", Payload: json.RawMessage(`{"initial":"source-1"}`)},
		{ID: "2", Payload: json.RawMessage(`{"organization":"org","location":"loc","topic":"pay"}`)},
		{ID: "3", Payload: json.RawMessage(`{"organization":"org","location":"loc","topic":"notices"}`)},
		{ID: "4", Payload: json.RawMessage(`{"organization":"org","location":"loc","topic":"cash"}`)},
		{ID: "5", Payload: json.RawMessage(`{"organization":"org","location":"loc","topic":"salon"}`)},
	}
	if err := sender.Send(context.Background(), adminOnly); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(forwarded) != 0 {
		t.Fatalf("expected 0 forwarded signals for admin-only topics, got %d", len(forwarded))
	}

	mixed := append(adminOnly,
		asyncsignals.Signal{ID: "6", Payload: json.RawMessage(`{"organization":"org","location":"loc","topic":"orders"}`)},
		asyncsignals.Signal{ID: "7", Payload: json.RawMessage(`{"organization":"org","location":"loc","topic":"kitchen"}`)},
		asyncsignals.Signal{ID: "8", Payload: json.RawMessage(`{"organization":"org","location":"loc","topic":"availability"}`)},
	)
	if err := sender.Send(context.Background(), mixed); err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if len(forwarded) != 3 || forwarded[0].ID != "6" || forwarded[1].ID != "7" || forwarded[2].ID != "8" {
		t.Fatalf("unexpected forwarded signals: %+v", forwarded)
	}
}
