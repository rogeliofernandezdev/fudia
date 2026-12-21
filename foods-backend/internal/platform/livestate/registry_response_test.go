package livestate

import (
	"context"
	"io"
	"net/http"
	"net/http/httptest"
	"testing"
	"time"
)

func TestCapturedResponseDoesNotWaitForDispatch(t *testing.T) {
	started := make(chan struct{})
	release := make(chan struct{})
	server := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, _ *http.Request) {
		out := httptest.NewRecorder()
		out.WriteHeader(http.StatusOK)
		_, _ = out.WriteString(`{"items":[]}`)
		writeCapturedResponse(w, out, func() {
			close(started)
			<-release
		})
	}))
	defer server.Close()
	defer close(release)

	ctx, cancel := context.WithTimeout(context.Background(), 3*time.Second)
	defer cancel()
	request, err := http.NewRequestWithContext(ctx, http.MethodGet, server.URL, nil)
	if err != nil {
		t.Fatal(err)
	}
	response, err := server.Client().Do(request)
	if err != nil {
		t.Fatal(err)
	}
	defer response.Body.Close()
	body, err := io.ReadAll(response.Body)
	if err != nil || string(body) != `{"items":[]}` {
		t.Fatalf("response waited for task dispatch: %q %v", body, err)
	}
	select {
	case <-started:
	case <-ctx.Done():
		t.Fatal("the durable wakeup was not dispatched")
	}
}
