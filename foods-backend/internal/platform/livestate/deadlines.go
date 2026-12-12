package livestate

import (
	"encoding/json"
	"net/url"
	"time"
)

// Attendance actions depend on the server's scheduled segment start. Publish
// once at that deadline instead of making the browser reread the workspace.
// Reuse the task continuation and its durable retry; closed sources expire.
func nextAttendanceChange(source string, payload []byte) time.Time {
	target, err := url.Parse(source)
	if err != nil || (target.Path != "/v1/admin/attendance" || target.Query().Get("view") != "marks") {
		return time.Time{}
	}
	var view struct {
		ObservedAt time.Time `json:"observedAt"`
		Rows       []struct {
			Cancelled   bool `json:"cancelled"`
			Calculation struct {
				ShiftStatus string `json:"shiftStatus"`
			} `json:"calculation"`
			Segments []struct {
				Start time.Time `json:"start"`
			} `json:"segments"`
		} `json:"rows"`
	}
	if json.Unmarshal(payload, &view) != nil || view.ObservedAt.IsZero() {
		return time.Time{}
	}
	var next time.Time
	for _, row := range view.Rows {
		if row.Cancelled || row.Calculation.ShiftStatus == "finished" {
			continue
		}
		for _, segment := range row.Segments {
			if segment.Start.After(view.ObservedAt) && (next.IsZero() || segment.Start.Before(next)) {
				next = segment.Start
			}
		}
	}
	return next
}
