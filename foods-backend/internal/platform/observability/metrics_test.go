package observability

import (
	"bytes"
	"strings"
	"testing"
	"time"
)

func TestHTTPMetricsUseCumulativeHistogramAndBoundUnknownMethods(t *testing.T) {
	m := NewHTTPMetrics()
	m.Observe("GET", "GET /orders/{id}", 200, 200*time.Millisecond)
	m.Observe("GET", "GET /orders/{id}", 503, time.Second)
	m.Observe("untrusted-method", "unmatched", 404, time.Millisecond)
	m.ObserveDatabase("GET", "GET /orders/{id}", 8, 250*time.Millisecond)
	var b bytes.Buffer
	m.WritePrometheus(&b)
	out := b.String()
	for _, wanted := range []string{`fudia_http_db_queries_total{method="GET",route="GET /orders/{id}"} 8`, `fudia_http_db_duration_seconds_total{method="GET",route="GET /orders/{id}"} 0.25`, `fudia_http_requests_total{method="GET",route="GET /orders/{id}",status="503"} 1`, `le="0.3"} 1`, `le="+Inf"} 2`, `fudia_http_duration_seconds_sum{method="GET",route="GET /orders/{id}"} 1.2`, `method="OTHER"`} {
		if !strings.Contains(out, wanted) {
			t.Fatalf("missing %s in %s", wanted, out)
		}
	}
	if strings.Contains(out, "untrusted-method") {
		t.Fatal("unbounded method label")
	}
}
