package observability

import (
	"fmt"
	"io"
	"sort"
	"sync"
	"time"
)

var durationBounds = []float64{.05, .1, .3, .5, 1, 3, 10, 30}

type httpKey struct {
	Method, Route string
	Status        int
}
type durationKey struct{ Method, Route string }
type durationHistogram struct {
	Count   uint64
	Sum     float64
	Buckets [8]uint64
}
type HTTPMetrics struct {
	mu        sync.Mutex
	counts    map[httpKey]uint64
	durations map[durationKey]durationHistogram
}

func NewHTTPMetrics() *HTTPMetrics {
	return &HTTPMetrics{counts: map[httpKey]uint64{}, durations: map[durationKey]durationHistogram{}}
}
func (m *HTTPMetrics) Observe(method, route string, status int, duration time.Duration) {
	m.mu.Lock()
	defer m.mu.Unlock()
	// Only matched route templates or one fixed unmatched bucket reach here.
	// Unknown HTTP methods share one bucket to prevent label cardinality abuse.
	switch method {
	case "GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS":
	default:
		method = "OTHER"
	}
	m.counts[httpKey{method, route, status}]++
	k := durationKey{method, route}
	h := m.durations[k]
	h.Count++
	h.Sum += duration.Seconds()
	for i, b := range durationBounds {
		if duration.Seconds() <= b {
			h.Buckets[i]++
		}
	}
	m.durations[k] = h
}
func (m *HTTPMetrics) WritePrometheus(w io.Writer) {
	m.mu.Lock()
	defer m.mu.Unlock()
	fmt.Fprintln(w, "# TYPE fudia_http_requests_total counter")
	counts := make([]httpKey, 0, len(m.counts))
	for k := range m.counts {
		counts = append(counts, k)
	}
	sort.Slice(counts, func(i, j int) bool { return fmt.Sprint(counts[i]) < fmt.Sprint(counts[j]) })
	for _, k := range counts {
		fmt.Fprintf(w, "fudia_http_requests_total{method=%q,route=%q,status=%q} %d\n", k.Method, k.Route, fmt.Sprint(k.Status), m.counts[k])
	}
	fmt.Fprintln(w, "# TYPE fudia_http_duration_seconds histogram")
	keys := make([]durationKey, 0, len(m.durations))
	for k := range m.durations {
		keys = append(keys, k)
	}
	sort.Slice(keys, func(i, j int) bool { return fmt.Sprint(keys[i]) < fmt.Sprint(keys[j]) })
	for _, k := range keys {
		h := m.durations[k]
		for i, b := range durationBounds {
			fmt.Fprintf(w, "fudia_http_duration_seconds_bucket{method=%q,route=%q,le=%q} %d\n", k.Method, k.Route, fmt.Sprint(b), h.Buckets[i])
		}
		fmt.Fprintf(w, "fudia_http_duration_seconds_bucket{method=%q,route=%q,le=\"+Inf\"} %d\n", k.Method, k.Route, h.Count)
		fmt.Fprintf(w, "fudia_http_duration_seconds_sum{method=%q,route=%q} %g\n", k.Method, k.Route, h.Sum)
		fmt.Fprintf(w, "fudia_http_duration_seconds_count{method=%q,route=%q} %d\n", k.Method, k.Route, h.Count)
	}
}
