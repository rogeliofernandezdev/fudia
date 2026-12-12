package livestate

import (
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"strings"
	"testing"
)

// Only the fixed demo emulator is reachable. This tests actual Firestore CAS,
// including a commit whose successful response was lost, without IAM/cloud.
func TestFirebaseEmulatorRecoversAfterCommittedPublicationLosesResponse(t *testing.T) {
	if os.Getenv("FUDIA_FIRESTORE_RULES") != "1" {
		t.Skip("explicit Firestore emulator required")
	}
	ctx := context.Background()
	const uid = "eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee"
	const id = "deadbeef-0000-4000-8000-000000000000"
	drop, commits := false, 0
	client := &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		if r.URL.Host != "firestore.googleapis.com" {
			return nil, fmt.Errorf("unexpected dependency: %s", r.URL.Host)
		}
		r = r.Clone(r.Context())
		r.URL.Scheme, r.URL.Host = "http", "127.0.0.1:18080"
		r.Header.Set("Authorization", "Bearer owner")
		response, err := http.DefaultTransport.RoundTrip(r)
		if err == nil && strings.HasSuffix(r.URL.Path, ":commit") {
			commits++
			if drop && response.StatusCode == 200 {
				drop = false
				_, _ = io.Copy(io.Discard, response.Body)
				response.Body.Close()
				return nil, errors.New("process lost acknowledgement after committed publication")
			}
		}
		return response, err
	})}
	model := Model{UID: uid, ID: id, Source: "/v1/admin/orders/synthetic", Version: 100, Status: 200, Topics: []string{"orders"}, Payload: json.RawMessage(`{"id":"synthetic","version":"100","total":"40.00"}`)}
	firebase := &Firebase{Project: "demo-fudia-live", HTTP: client}
	if err := firebase.Publish(ctx, []Model{model}); err != nil {
		t.Fatal(err)
	}
	drop = true
	model.Version, model.Payload = 101, json.RawMessage(`{"id":"synthetic","version":"101","total":"48.00"}`)
	if err := firebase.Publish(ctx, []Model{model}); err == nil {
		t.Fatal("a lost acknowledgement must remain retryable")
	}
	// A new publisher has no memory of its predecessor. Persisted CAS must make
	// both the same revision and an older task harmless.
	restarted := &Firebase{Project: "demo-fudia-live", HTTP: client}
	if err := restarted.Publish(ctx, []Model{model}); err != nil {
		t.Fatal(err)
	}
	old := model
	old.Version, old.Payload = 100, json.RawMessage(`{"total":"old"}`)
	if err := restarted.Publish(ctx, []Model{old}); err != nil {
		t.Fatal(err)
	}
	if commits != 2 {
		t.Fatalf("duplicate/old work rewrote Firestore: %d commits", commits)
	}
	read, _ := http.NewRequestWithContext(ctx, "GET", "http://127.0.0.1:18080/v1/"+firebase.documents()+"/liveUsers/"+uid+"/queries/"+id, nil)
	read.Header.Set("Authorization", "Bearer owner")
	response, err := http.DefaultClient.Do(read)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	var document struct {
		Fields map[string]struct{ StringValue string }
	}
	if err := json.NewDecoder(response.Body).Decode(&document); err != nil {
		t.Fatal(err)
	}
	if response.StatusCode != 200 || document.Fields["version"].StringValue != "101" || document.Fields["payload"].StringValue != string(model.Payload) {
		t.Fatalf("committed publication regressed: HTTP %d %+v", response.StatusCode, document.Fields)
	}
}
