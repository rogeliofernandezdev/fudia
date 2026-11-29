package main

import (
	"fmt"
	"io"
	"runtime"
	"sort"
	"time"

	reportapp "github.com/foods-platform/foods-backend/internal/modules/reporting/application"
	"github.com/jackc/pgx/v5/pgxpool"
)

var processStarted = time.Now()

type processState struct{ dbUp, ready, operationalUp bool }

func gauge(value bool) int {
	if value {
		return 1
	}
	return 0
}

// writeProcessMetrics publishes build information and the instance health
// seen by this scrape. fudia_ready mirrors /health/ready: database reachable
// and the process not terminating.
func writeProcessMetrics(w io.Writer, state processState) {
	fmt.Fprintf(w, "# TYPE fudia_build_info gauge\nfudia_build_info{version=%q,go_version=%q} 1\n", version, runtime.Version())
	fmt.Fprintf(w, "# TYPE fudia_process_start_time_seconds gauge\nfudia_process_start_time_seconds %d\n", processStarted.Unix())
	fmt.Fprintf(w, "# TYPE fudia_db_up gauge\nfudia_db_up %d\n", gauge(state.dbUp))
	fmt.Fprintf(w, "# TYPE fudia_ready gauge\nfudia_ready %d\n", gauge(state.ready))
	fmt.Fprintf(w, "# TYPE fudia_operational_metrics_up gauge\nfudia_operational_metrics_up %d\n", gauge(state.operationalUp))
}

// writeOperationalMetrics groups samples by name (the text format requires
// one contiguous family per name) and declares them as gauges. Labels are
// limited to the fixed queue names; there are no tenant labels.
func writeOperationalMetrics(w io.Writer, values []reportapp.OperationalMetric) {
	sorted := append([]reportapp.OperationalMetric(nil), values...)
	sort.SliceStable(sorted, func(i, j int) bool {
		if sorted[i].Name != sorted[j].Name {
			return sorted[i].Name < sorted[j].Name
		}
		return sorted[i].Queue < sorted[j].Queue
	})
	previous := ""
	for _, m := range sorted {
		if m.Name != previous {
			fmt.Fprintf(w, "# TYPE %s gauge\n", m.Name)
			previous = m.Name
		}
		if m.Queue != "" {
			fmt.Fprintf(w, "%s{queue=%q} %g\n", m.Name, m.Queue, m.Value)
		} else {
			fmt.Fprintf(w, "%s %g\n", m.Name, m.Value)
		}
	}
}

// writePoolMetrics exposes pgxpool occupancy and acquire waits. Counters are
// cumulative since the process started; use rate()/increase() in queries.
func writePoolMetrics(w io.Writer, stats *pgxpool.Stat) {
	fmt.Fprintf(w, "# TYPE fudia_db_pool_acquired gauge\nfudia_db_pool_acquired %d\n", stats.AcquiredConns())
	fmt.Fprintf(w, "# TYPE fudia_db_pool_idle gauge\nfudia_db_pool_idle %d\n", stats.IdleConns())
	fmt.Fprintf(w, "# TYPE fudia_db_pool_total gauge\nfudia_db_pool_total %d\n", stats.TotalConns())
	fmt.Fprintf(w, "# TYPE fudia_db_pool_max gauge\nfudia_db_pool_max %d\n", stats.MaxConns())
	fmt.Fprintf(w, "# TYPE fudia_db_pool_acquires_total counter\nfudia_db_pool_acquires_total %d\n", stats.AcquireCount())
	fmt.Fprintf(w, "# TYPE fudia_db_pool_empty_acquires_total counter\nfudia_db_pool_empty_acquires_total %d\n", stats.EmptyAcquireCount())
	fmt.Fprintf(w, "# TYPE fudia_db_pool_canceled_acquires_total counter\nfudia_db_pool_canceled_acquires_total %d\n", stats.CanceledAcquireCount())
	fmt.Fprintf(w, "# TYPE fudia_db_pool_acquire_duration_seconds_total counter\nfudia_db_pool_acquire_duration_seconds_total %g\n", stats.AcquireDuration().Seconds())
	fmt.Fprintf(w, "# TYPE fudia_db_pool_empty_acquire_wait_seconds_total counter\nfudia_db_pool_empty_acquire_wait_seconds_total %g\n", stats.EmptyAcquireWaitTime().Seconds())
}
