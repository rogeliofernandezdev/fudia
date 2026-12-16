package livestate

import (
	"bytes"
	"compress/gzip"
	"context"
	"encoding/base64"
	"encoding/json"
	"io"
	"net/http"
	"strings"
	"testing"
)

func TestLargeFullPayloadFitsOneDocumentWithoutLosingContent(t *testing.T) {
	original, err := json.Marshal(map[string]string{"message": strings.Repeat("Pedido listo para recoger · ", 50000)})
	if err != nil {
		t.Fatal(err)
	}
	encoded, encoding, err := encodePayload(original)
	if err != nil {
		t.Fatal(err)
	}
	if encoding != "gzip-base64" || len(encoded) > 768*1024 {
		t.Fatal("large response was not compressed")
	}
	compressed, err := base64.StdEncoding.DecodeString(encoded)
	if err != nil {
		t.Fatal(err)
	}
	reader, err := gzip.NewReader(bytes.NewReader(compressed))
	if err != nil {
		t.Fatal(err)
	}
	defer reader.Close()
	recovered, err := io.ReadAll(reader)
	if err != nil || !bytes.Equal(recovered, original) {
		t.Fatal("full response changed")
	}
}

type transportFunc func(*http.Request) (*http.Response, error)

func (f transportFunc) RoundTrip(r *http.Request) (*http.Response, error) { return f(r) }
func TestFirebasePublicationRejectsOldVersionsAndRetriesCASConflict(t *testing.T) {
	for _, test := range []struct {
		name    string
		version int64
		status  int
		commit  bool
		failure bool
	}{
		{"old delivery", 99, 200, false, false}, {"same delivery", 100, 200, false, false}, {"new complete payload", 101, 200, true, false}, {"concurrent newer write", 101, 409, true, true},
	} {
		t.Run(test.name, func(t *testing.T) {
			commits := 0
			firebase := &Firebase{Project: "demo-fudia-live"}
			firebase.HTTP = &http.Client{Transport: transportFunc(func(request *http.Request) (*http.Response, error) {
				var input map[string]any
				if err := json.NewDecoder(request.Body).Decode(&input); err != nil {
					t.Fatal(err)
				}
				if strings.HasSuffix(request.URL.Path, ":batchGet") {
					name := input["documents"].([]any)[0]
					body, _ := json.Marshal([]any{map[string]any{"found": map[string]any{"name": name, "fields": map[string]any{"version": map[string]string{"integerValue": "100"}}, "updateTime": "2030-01-01T00:00:00Z"}}})
					return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader(string(body)))}, nil
				}
				commits++
				write := input["writes"].([]any)[0].(map[string]any)
				if write["currentDocument"].(map[string]any)["updateTime"] != "2030-01-01T00:00:00Z" {
					t.Fatal("missing CAS")
				}
				fields := write["update"].(map[string]any)["fields"].(map[string]any)
				if fields["payload"].(map[string]any)["stringValue"] != `{"items":[{"message":"Pedido listo"}]}` {
					t.Fatal("full content missing")
				}
				return &http.Response{StatusCode: test.status, Body: io.NopCloser(strings.NewReader(`{}`))}, nil
			})}
			err := firebase.Publish(context.Background(), []Model{{UID: "uid", ID: "source", Source: "/v1/admin/notices", Version: test.version, Status: 200, Topics: []string{"notices"}, Payload: json.RawMessage(`{"items":[{"message":"Pedido listo"}]}`)}})
			if (err != nil) != test.failure || (commits > 0) != test.commit {
				t.Fatalf("commits=%d err=%v", commits, err)
			}
		})
	}
}

func TestFirebaseConflictRetriesUnrelatedDocumentAndPreservesNewerVersion(t *testing.T) {
	var reads, commits int
	firebase := &Firebase{Project: "demo-fudia-live"}
	first := firebase.documents() + "/liveUsers/user/queries/first"
	second := firebase.documents() + "/liveUsers/user/queries/second"
	firebase.HTTP = &http.Client{Transport: transportFunc(func(r *http.Request) (*http.Response, error) {
		if strings.HasSuffix(r.URL.Path, ":batchGet") {
			reads++
			version := "9"
			if reads > 1 {
				version = "11"
			}
			data, _ := json.Marshal([]any{map[string]any{"found": map[string]any{
				"name": first, "updateTime": "2030-01-01T00:00:00Z",
				"fields": map[string]any{"version": map[string]string{"stringValue": version}},
			}}, map[string]any{"missing": second}})
			return &http.Response{StatusCode: 200, Body: io.NopCloser(bytes.NewReader(data))}, nil
		}
		commits++
		if commits == 1 {
			return &http.Response{StatusCode: 400, Body: io.NopCloser(strings.NewReader(`{"error":{"status":"FAILED_PRECONDITION"}}`))}, nil
		}
		var body struct {
			Writes []struct{ Update struct{ Name string } }
		}
		if err := json.NewDecoder(r.Body).Decode(&body); err != nil {
			t.Fatal(err)
		}
		if len(body.Writes) != 1 || body.Writes[0].Update.Name != second {
			t.Fatal("retry attempted to overwrite a superseding document")
		}
		return &http.Response{StatusCode: 200, Body: io.NopCloser(strings.NewReader("{}"))}, nil
	})}
	err := firebase.Publish(context.Background(), []Model{
		{UID: "user", ID: "first", Version: 10, Payload: []byte("{}")},
		{UID: "user", ID: "second", Version: 10, Payload: []byte("{}")},
	})
	if err != nil || reads != 2 || commits != 2 {
		t.Fatalf("reads=%d commits=%d err=%v", reads, commits, err)
	}
}
