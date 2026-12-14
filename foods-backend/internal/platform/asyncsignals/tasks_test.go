package asyncsignals

import (
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"reflect"
	"strings"
	"testing"
)

type taskHTTP func(*http.Request) (*http.Response, error)

func (f taskHTTP) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }

func TestPriorityAlertsHaveAnIndependentTaskAndStableRetries(t *testing.T) {
	var batches [][]Signal
	var names []string
	tasks := &Tasks{Queue: "projects/demo/locations/us-central1/queues/live", Target: "https://api.example.test", Path: "/internal/live/publish", IncludeSignals: true, PriorityTopics: []string{"notices"}}
	tasks.Client = &http.Client{Transport: taskHTTP(func(r *http.Request) (*http.Response, error) {
		var request struct {
			Task struct {
				Name string `json:"name"`
				HTTP struct {
					Body string `json:"body"`
				} `json:"httpRequest"`
			} `json:"task"`
		}
		if err := json.NewDecoder(r.Body).Decode(&request); err != nil {
			return nil, err
		}
		data, err := base64.StdEncoding.DecodeString(request.Task.HTTP.Body)
		if err != nil {
			return nil, err
		}
		var payload struct {
			Signals []Signal `json:"signals"`
		}
		if err = json.Unmarshal(data, &payload); err != nil {
			return nil, err
		}
		names = append(names, request.Task.Name)
		batches = append(batches, payload.Signals)
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(`{}`))}, nil
	})}
	regular := Signal{ID: "order", Revision: 1, Payload: json.RawMessage(`{"topic":"orders"}`)}
	notice := Signal{ID: "notice", Revision: 2, Payload: json.RawMessage(`{"topic":"notices"}`)}
	initial := Signal{ID: "initial", Revision: 3, Payload: json.RawMessage(`{"initial":"source"}`)}
	for range 2 {
		if err := tasks.Send(context.Background(), []Signal{regular, notice, initial}); err != nil {
			t.Fatal(err)
		}
	}
	if len(batches) != 4 || !reflect.DeepEqual(batches[0], []Signal{notice}) || !reflect.DeepEqual(batches[1], []Signal{regular, initial}) {
		t.Fatalf("alerts wait behind unrelated projections: %+v", batches)
	}
	if names[0] != names[2] || names[1] != names[3] || names[0] == names[1] {
		t.Fatal("task retry identities changed or batches share an identity")
	}
	// A newer report must not create another task for an unchanged alert.
	regular.Revision++
	if err := tasks.Send(context.Background(), []Signal{regular, notice}); err != nil {
		t.Fatal(err)
	}
	if names[4] != names[0] || names[5] == names[1] {
		t.Fatal("unrelated revisions changed the alert's task identity")
	}
}
