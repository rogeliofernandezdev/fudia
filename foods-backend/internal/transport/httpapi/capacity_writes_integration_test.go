package httpapi

import (
	"context"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"net/http/httptest"
	"os"
	"sort"
	"strings"
	"sync"
	"sync/atomic"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
)

// TestCapacityWriteOrders mide escrituras representativas del negocio contra
// PostgreSQL real: alta de pedido de mostrador con Idempotency-Key seguida de
// «Enviar comanda» a Cocina. Un inyector de alcance exclusivo de pruebas
// sustituye la autenticación; el resultado no es un certificado de capacidad
// productiva ni mide la red completa.
func TestCapacityWriteOrders(t *testing.T) {
	if os.Getenv("FUDIA_LOAD_TEST") != "1" {
		t.Skip("enable FUDIA_LOAD_TEST=1 to measure database-backed HTTP write capacity")
	}
	pool := integrationPool(t)
	s := seedInventoryScope(t, pool)
	api := New(pool)
	ctx := context.Background()
	nonce := time.Now().UnixNano()

	var productID string
	if err := pool.QueryRow(ctx, `
		INSERT INTO products(organization_id,sku,name,price,active,product_type,quantity_control,service_destination)
		VALUES($1,$2,'Lomo saltado capacity',30,true,'prepared','none','kitchen') RETURNING id
	`, s.OrganizationID, fmt.Sprintf("CAP-W%d", nonce)).Scan(&productID); err != nil {
		t.Fatal(err)
	}

	// Cada operación lleva una clave de idempotencia propia, como un intento
	// real del personal; un reintento con los mismos datos reutilizaría su clave.
	var operations atomic.Int64
	handler := http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		key := fmt.Sprintf("capacity-writes-%d-%d", nonce, operations.Add(1))
		r = r.WithContext(idempotency.WithKey(context.WithValue(r.Context(), scopeKey{}, s), key))
		if r.Method == http.MethodPost && r.URL.Path == "/v1/admin/orders" {
			api.handlers.Orders.CreateOrder(w, r)
			return
		}
		if r.Method == http.MethodPost && strings.HasPrefix(r.URL.Path, "/v1/admin/orders/") && strings.HasSuffix(r.URL.Path, "/send") {
			r.SetPathValue("id", strings.TrimSuffix(strings.TrimPrefix(r.URL.Path, "/v1/admin/orders/"), "/send"))
			api.handlers.Orders.SendOrder(w, r)
			return
		}
		http.NotFound(w, r)
	})
	server := httptest.NewServer(handler)
	defer server.Close()
	client := &http.Client{Timeout: 30 * time.Second, Transport: &http.Transport{MaxIdleConns: 256, MaxIdleConnsPerHost: 256, MaxConnsPerHost: 256}}
	defer client.CloseIdleConnections()

	// Una operación completa = alta (201) + envío a cocina (200).
	operate := func() (int, time.Duration) {
		t0 := time.Now()
		body := fmt.Sprintf(`{"channel":"mostrador","customerName":"Capacity","items":[{"productId":%q,"qty":1}]}`, productID)
		create, err := client.Post(server.URL+"/v1/admin/orders", "application/json", strings.NewReader(body))
		if err != nil {
			return 0, time.Since(t0)
		}
		data, _ := io.ReadAll(create.Body)
		_ = create.Body.Close()
		if create.StatusCode != http.StatusCreated {
			return create.StatusCode, time.Since(t0)
		}
		var created struct {
			ID     string `json:"id"`
			Status string `json:"status"`
		}
		if json.Unmarshal(data, &created) != nil || created.ID == "" {
			return 0, time.Since(t0)
		}
		if created.Status != "nuevo" {
			return 0, time.Since(t0)
		}
		send, err := client.Post(server.URL+"/v1/admin/orders/"+created.ID+"/send", "application/json", nil)
		if err != nil {
			return 0, time.Since(t0)
		}
		_, _ = io.Copy(io.Discard, send.Body)
		_ = send.Body.Close()
		return send.StatusCode, time.Since(t0)
	}
	if status, _ := operate(); status != http.StatusOK {
		t.Fatalf("warmup returned HTTP %d", status)
	}

	report := capacityReport{Scenario: "HTTP order create (Idempotency-Key) + kitchen send, real PostgreSQL, test-only scope injector", Commit: os.Getenv("GITHUB_SHA"), Environment: os.Getenv("FUDIA_LOAD_ENV")}
	total := 0
	for _, stage := range []struct{ workers, requests int }{{1, 40}, {8, 160}, {32, 320}, {64, 320}} {
		jobs := make(chan struct{}, stage.requests)
		for i := 0; i < stage.requests; i++ {
			jobs <- struct{}{}
		}
		close(jobs)
		durations := make(chan time.Duration, stage.requests)
		results := make(chan int, stage.requests)
		var wg sync.WaitGroup
		started := time.Now()
		for i := 0; i < stage.workers; i++ {
			wg.Add(1)
			go func() {
				defer wg.Done()
				for range jobs {
					status, elapsed := operate()
					durations <- elapsed
					results <- status
				}
			}()
		}
		wg.Wait()
		elapsed := time.Since(started)
		close(durations)
		close(results)
		latencies := make([]time.Duration, 0, stage.requests)
		for d := range durations {
			latencies = append(latencies, d)
		}
		sort.Slice(latencies, func(i, j int) bool { return latencies[i] < latencies[j] })
		passed := 0
		for status := range results {
			if status == http.StatusOK {
				passed++
			}
		}
		total += stage.requests
		entry := capacityResult{Workers: stage.workers, Requests: stage.requests, Success: passed, Errors: stage.requests - passed, RPS: float64(stage.requests) / elapsed.Seconds(), P50MS: capacityPercentile(latencies, 0.5), P95MS: capacityPercentile(latencies, 0.95), P99MS: capacityPercentile(latencies, 0.99), ElapsedMS: float64(elapsed.Milliseconds())}
		report.Stages = append(report.Stages, entry)
		t.Logf("CAPACITY writes workers=%d total=%d success=%d errors=%d ops/s=%.1f p50=%.2fms p95=%.2fms p99=%.2fms", entry.Workers, entry.Requests, entry.Success, entry.Errors, entry.RPS, entry.P50MS, entry.P95MS, entry.P99MS)
		if entry.Errors > 0 {
			t.Errorf("%d/%d order write operations failed with %d workers", entry.Errors, entry.Requests, entry.Workers)
		}
	}
	reportPath := os.Getenv("FUDIA_LOAD_WRITES_REPORT")
	if reportPath == "" {
		reportPath = "capacity-writes-report.json"
	}
	if data, err := json.MarshalIndent(report, "", "  "); err != nil {
		t.Error(err)
	} else if err := os.WriteFile(reportPath, data, 0600); err != nil {
		t.Error(err)
	}
	// Ningún par aceptado puede perderse: la base conserva una fila confirmada
	// por cada operación del reporte (más el calentamiento).
	var confirmed int
	if err := pool.QueryRow(context.Background(), `
		SELECT count(*) FROM orders WHERE organization_id=$1 AND status='confirmado'`, s.OrganizationID).Scan(&confirmed); err != nil {
		t.Fatal(err)
	}
	if confirmed != total+1 {
		t.Errorf("confirmed orders=%d, want %d (one per successful operation plus warmup)", confirmed, total+1)
	}
}
