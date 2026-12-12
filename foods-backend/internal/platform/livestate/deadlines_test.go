package livestate

import (
	"testing"
	"time"
)

func TestAttendanceSchedulesOnlyTheNextActiveSegmentOnServerTime(t *testing.T) {
	source := "/v1/admin/attendance?from=2030-12-11&to=2030-12-12&view=marks"
	raw := []byte(`{"observedAt":"2030-12-12T15:00:00Z","rows":[
      {"segments":[{"start":"2030-12-12T14:00:00Z"},{"start":"2030-12-12T19:00:00Z"}]},
      {"cancelled":true,"segments":[{"start":"2030-12-12T15:30:00Z"}]},
      {"calculation":{"shiftStatus":"finished"},"segments":[{"start":"2030-12-12T16:00:00Z"}]},
      {"segments":[{"start":"2030-12-12T18:00:00Z"}]}
    ]}`)
	expected, _ := time.Parse(time.RFC3339, "2030-12-12T18:00:00Z")
	if got := nextAttendanceChange(source, raw); !got.Equal(expected) {
		t.Fatal("wrong server deadline", got)
	}
	for _, ignored := range []string{"/v1/admin/attendance?view=full", "/v1/admin/attendance/schedules?view=marks", "/v1/admin/orders/floor"} {
		if !nextAttendanceChange(ignored, raw).IsZero() {
			t.Fatal("unrelated source queued a task", ignored)
		}
	}
	for _, raw := range [][]byte{[]byte(`{}`), []byte(`invalid`), []byte(`{"observedAt":"2030-12-12T15:00:00Z","rows":[{"segments":[{"start":"2030-12-12T15:00:00Z"}]}]}`)} {
		if !nextAttendanceChange(source, raw).IsZero() {
			t.Fatal("past or missing deadline queued a task")
		}
	}
}
