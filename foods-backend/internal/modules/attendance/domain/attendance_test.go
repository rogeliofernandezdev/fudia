package domain

import (
	"math"
	"testing"
	"time"
)

func ptr[T any](v T) *T { return &v }
func at(value string) time.Time {
	v, e := time.Parse(time.RFC3339, value)
	if e != nil {
		panic(e)
	}
	return v
}
func jornada() Journey {
	return Journey{EmployeeID: "person", LocationID: "A", Date: "2026-12-05", Kind: "ordinary", Terms: Terms{EffectiveFrom: "2026-01-01", Active: true, Mode: "monthly", Rate: 150000}, Policy: Policy{BreakMode: "none", ToleranceMinutes: ptr(10), MonthlyRule: "calendar_days", AbsenceRule: "none"}, Segments: []Segment{{at("2026-12-05T08:00:00-05:00"), at("2026-12-05T16:00:00-05:00")}}, Marks: []Mark{}}
}
func TestWorkingTimeBoundaries(t *testing.T) {
	now := at("2026-12-06T12:00:00-05:00")
	t.Run("tolerance is independent of actual lateness", func(t *testing.T) {
		j := jornada()
		j.Marks = []Mark{{Kind: "entry", At: j.Segments[0].Start.Add(15 * time.Minute)}, {Kind: "exit", At: j.Segments[0].End}}
		c := Calculate(j, now)
		if c.LateMinutes != 15 || c.BeyondTolerance != 5 || c.Status != "late" || c.EffectiveMinutes != 465 {
			t.Fatalf("%+v", c)
		}
	})
	t.Run("early entry and gap entry disabled", func(t *testing.T) {
		j := jornada()
		if len(Calculate(j, j.Segments[0].Start.Add(-time.Second)).NextActions) != 0 {
			t.Fatal("early entry")
		}
		j.Segments = []Segment{{at("2026-12-05T08:00:00-05:00"), at("2026-12-05T12:00:00-05:00")}, {at("2026-12-05T16:00:00-05:00"), at("2026-12-05T20:00:00-05:00")}}
		if len(Calculate(j, at("2026-12-05T14:00:00-05:00")).NextActions) != 0 {
			t.Fatal("gap entry")
		}
	})
	t.Run("fixed versus marked never double deducts", func(t *testing.T) {
		j := jornada()
		j.Policy.BreakMode = "fixed"
		j.Policy.FixedBreakMinutes = ptr(60)
		j.Marks = []Mark{{Kind: "entry", At: j.Segments[0].Start}, {Kind: "exit", At: j.Segments[0].End}}
		if c := Calculate(j, now); c.EffectiveMinutes != 420 || c.BreakMinutes != 60 {
			t.Fatalf("%+v", c)
		}
		if ValidateSequence([]Mark{{Kind: "entry", At: j.Segments[0].Start}, {Kind: "break_start", At: j.Segments[0].Start.Add(time.Hour)}}, "fixed") == nil {
			t.Fatal("fixed accepted break mark")
		}
		j.Policy.BreakMode = "marked"
		j.Marks = []Mark{{Kind: "entry", At: j.Segments[0].Start}, {Kind: "break_start", At: j.Segments[0].Start.Add(time.Hour)}, {Kind: "break_end", At: j.Segments[0].Start.Add(90 * time.Minute)}, {Kind: "exit", At: j.Segments[0].End}}
		if c := Calculate(j, now); c.EffectiveMinutes != 450 || c.BreakMinutes != 30 {
			t.Fatalf("%+v", c)
		}
	})
	t.Run("split shift excludes unworked interval", func(t *testing.T) {
		j := jornada()
		j.Segments = []Segment{{at("2026-12-05T08:00:00-05:00"), at("2026-12-05T12:00:00-05:00")}, {at("2026-12-05T16:00:00-05:00"), at("2026-12-05T20:00:00-05:00")}}
		j.Marks = []Mark{{Kind: "entry", At: j.Segments[0].Start}, {Kind: "exit", At: j.Segments[1].End}}
		if c := Calculate(j, now); c.EffectiveMinutes != 480 {
			t.Fatalf("%+v", c)
		}
	})
	t.Run("overnight remains one origin date", func(t *testing.T) {
		zone, _ := time.LoadLocation("America/Lima")
		segments, e := Expand("2026-12-05", []Slot{{Weekday: 6, Start: "20:00", End: "04:00"}}, zone)
		if e != nil || len(segments) != 1 || segments[0].End.Sub(segments[0].Start) != 8*time.Hour {
			t.Fatalf("%v %v", segments, e)
		}
		j := jornada()
		j.Segments = segments
		j.Marks = []Mark{{Kind: "entry", At: segments[0].Start}, {Kind: "exit", At: segments[0].End}}
		if c := Calculate(j, now); c.EffectiveMinutes != 480 || c.ShiftStatus != "finished" {
			t.Fatalf("%+v", c)
		}
	})
	t.Run("extra time never creates eventual amount", func(t *testing.T) {
		j := jornada()
		j.Marks = []Mark{{Kind: "entry", At: j.Segments[0].Start}, {Kind: "exit", At: j.Segments[0].End.Add(2 * time.Hour)}}
		c := Calculate(j, now)
		if c.ExtraMinutes != 120 || j.Kind != "ordinary" {
			t.Fatalf("%+v", c)
		}
	})
	t.Run("early exit closes the final segment", func(t *testing.T) {
		j := jornada()
		exit := j.Segments[0].End.Add(-time.Hour)
		j.Marks = []Mark{{Kind: "entry", At: j.Segments[0].Start}, {Kind: "exit", At: exit}}
		if c := Calculate(j, exit); c.ShiftStatus != "finished" || c.EarlyMinutes != 60 {
			t.Fatalf("%+v", c)
		}
	})
	t.Run("absence justification does not imply pay", func(t *testing.T) {
		j := jornada()
		j.Justified = true
		j.PaidAbsence = false
		c := Calculate(j, now)
		if c.Status != "justified" || j.PaidAbsence {
			t.Fatalf("%+v", c)
		}
	})
	t.Run("incomplete evidence is never fabricated", func(t *testing.T) {
		j := jornada()
		j.Marks = []Mark{{Kind: "entry", At: j.Segments[0].Start}}
		c := Calculate(j, now)
		if c.Status != "incomplete" || len(j.Marks) != 1 {
			t.Fatalf("%+v", c)
		}
	})
	t.Run("holiday unscheduled exit can be validated same day", func(t *testing.T) {
		j := jornada()
		j.Unscheduled = true
		j.Validated = true
		j.Marks = []Mark{{Kind: "entry", At: j.Segments[0].Start}, {Kind: "exit", At: j.Segments[0].Start.Add(time.Hour)}}
		c := Calculate(j, j.Marks[1].At)
		if c.PlannedMinutes != 0 || c.ShiftStatus != "finished" || c.EffectiveMinutes != 60 {
			t.Fatalf("%+v", c)
		}
	})
}
func TestRatesAndLocalAttribution(t *testing.T) {
	now := at("2027-01-01T00:00:00-05:00")
	j := jornada()
	e := Employee{ID: "person", Terms: []Terms{j.Terms}}
	j.Marks = []Mark{{Kind: "entry", At: j.Segments[0].Start}, {Kind: "exit", At: j.Segments[0].End}}
	j.Validated = true
	t.Run("monthly plus event", func(t *testing.T) {
		event := j
		event.Kind = "eventual"
		event.AgreedAmount = 5000
		out := EstimateJourneys([]Journey{j, event}, e, "A", "2026-12-01", "2026-12-31", now)
		if out.Habitual != 150000 || out.Eventual != 5000 || out.Total != 155000 || len(out.Pending) > 0 {
			t.Fatalf("%+v", out)
		}
	})
	t.Run("weekday daily rates", func(t *testing.T) {
		sat := j
		sat.Terms.Mode = "daily"
		sat.Terms.WeekdayRates = map[int]int64{6: 2500, 0: 4000}
		sun := sat
		sun.Date = "2026-12-06"
		out := EstimateJourneys([]Journey{sat, sun}, e, "A", "2026-12-01", "2026-12-31", now)
		if out.Habitual != 6500 {
			t.Fatalf("%+v", out)
		}
	})
	t.Run("monthly allocation does not duplicate at another local", func(t *testing.T) {
		b := j
		b.LocationID = "B"
		aout := EstimateJourneys([]Journey{j, b}, e, "A", "2026-12-01", "2026-12-31", now)
		bout := EstimateJourneys([]Journey{j, b}, e, "B", "2026-12-01", "2026-12-31", now)
		if aout.Habitual != 75000 || bout.Habitual != 75000 {
			t.Fatalf("%+v %+v", aout, bout)
		}
	})
	t.Run("missing statutory holiday rule is pending", func(t *testing.T) {
		h := j
		h.Holiday = "Feriado oficial"
		out := EstimateJourneys([]Journey{h}, e, "A", "2026-12-01", "2026-12-31", now)
		if len(out.Pending) == 0 || out.Additional != 0 {
			t.Fatalf("%+v", out)
		}
	})
	t.Run("paid justified absence keeps monthly salary", func(t *testing.T) {
		absence := j
		absence.Marks = nil
		absence.Justified = true
		absence.PaidAbsence = true
		absence.Policy.AbsenceRule = "calendar_proration"
		out := EstimateJourneys([]Journey{absence}, e, "A", "2026-12-01", "2026-12-31", now)
		if out.Habitual != 150000 || out.Adjustments != 0 {
			t.Fatalf("%+v", out)
		}
	})
	t.Run("historical rates remain effective", func(t *testing.T) {
		e2 := e
		e2.Terms = append([]Terms{}, e.Terms...)
		next := j.Terms
		next.EffectiveFrom = "2027-01-01"
		next.Rate = 200000
		e2.Terms = append(e2.Terms, next)
		old, ok := e2.At("2026-12-05")
		if !ok || old.Rate != 150000 {
			t.Fatalf("%+v", old)
		}
	})
}
func TestGPSAndSequenceRejections(t *testing.T) {
	p := Policy{RadiusMeters: ptr(100.0), MaxAccuracyMeters: ptr(30.0)}
	for _, c := range []struct {
		lat, lon, acc float64
		valid         bool
	}{{-12, -77, 5, true}, {-13, -77, 5, false}, {-12, -77, 50, false}, {math.NaN(), -77, 5, false}, {-12, -77, 0, false}} {
		if err := ValidatePosition(c.lat, c.lon, c.acc, -12, -77, p); (err == nil) != c.valid {
			t.Fatalf("%+v: %v", c, err)
		}
	}
	if ValidateSequence([]Mark{{Kind: "exit", At: time.Now()}}, "none") == nil {
		t.Fatal("exit before entry")
	}
	j := jornada()
	if ValidateSequence([]Mark{{Kind: "entry", At: j.Segments[0].Start}, {Kind: "entry", At: j.Segments[0].Start.Add(time.Minute)}}, "marked") == nil {
		t.Fatal("duplicate entry")
	}
}
