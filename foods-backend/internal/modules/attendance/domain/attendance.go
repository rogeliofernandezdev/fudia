// Package domain calculates attendance without transport or persistence.
package domain

import (
	"fmt"
	"math"
	"sort"
	"time"
)

type Option struct {
	Value string `json:"value"`
	Label string `json:"label"`
}
type Terms struct {
	EffectiveFrom string        `json:"effectiveFrom"`
	JobTitle      string        `json:"jobTitle"`
	LocationID    string        `json:"locationId"`
	Active        bool          `json:"active"`
	Mode          string        `json:"mode"`
	Rate          int64         `json:"rate"` // Minor currency units.
	WeekdayRates  map[int]int64 `json:"weekdayRates"`
}
type Employee struct {
	BasicActive *bool   `json:"active,omitempty"`
	ID          string  `json:"id"`
	Document    string  `json:"document"`
	Name        string  `json:"name"`
	Contact     string  `json:"contact"`
	UserID      string  `json:"userId"`
	Terms       []Terms `json:"terms"`
}

func (e Employee) At(date string) (Terms, bool) {
	var out Terms
	found := false
	for _, t := range e.Terms {
		if t.EffectiveFrom <= date && (!found || t.EffectiveFrom > out.EffectiveFrom) {
			out = t
			found = true
		}
	}
	return out, found
}

type Policy struct {
	RadiusMeters      *float64 `json:"radiusMeters"`
	MaxAccuracyMeters *float64 `json:"maxAccuracyMeters"`
	ToleranceMinutes  *int     `json:"toleranceMinutes"`
	BreakMode         string   `json:"breakMode"`
	FixedBreakMinutes *int     `json:"fixedBreakMinutes"`
	ExtraHourlyRate   *int64   `json:"extraHourlyRate"`
	HolidayHourlyRate *int64   `json:"holidayHourlyRate"`
	MonthlyRule       string   `json:"monthlyRule"`
	AbsenceRule       string   `json:"absenceRule"`
	PaymentApproval   *bool    `json:"paymentApproval"`
	WorksHolidays     *bool    `json:"worksHolidays"`
}

func Merge(base, local Policy) Policy {
	if local.RadiusMeters != nil {
		base.RadiusMeters = local.RadiusMeters
	}
	if local.MaxAccuracyMeters != nil {
		base.MaxAccuracyMeters = local.MaxAccuracyMeters
	}
	if local.ToleranceMinutes != nil {
		base.ToleranceMinutes = local.ToleranceMinutes
	}
	if local.BreakMode != "" {
		base.BreakMode = local.BreakMode
	}
	if local.FixedBreakMinutes != nil {
		base.FixedBreakMinutes = local.FixedBreakMinutes
	}
	if local.ExtraHourlyRate != nil {
		base.ExtraHourlyRate = local.ExtraHourlyRate
	}
	if local.HolidayHourlyRate != nil {
		base.HolidayHourlyRate = local.HolidayHourlyRate
	}
	if local.MonthlyRule != "" {
		base.MonthlyRule = local.MonthlyRule
	}
	if local.AbsenceRule != "" {
		base.AbsenceRule = local.AbsenceRule
	}
	if local.PaymentApproval != nil {
		base.PaymentApproval = local.PaymentApproval
	}
	if local.WorksHolidays != nil {
		base.WorksHolidays = local.WorksHolidays
	}
	return base
}

type PolicyVersion struct {
	LocationID    string `json:"locationId"`
	EffectiveFrom string `json:"effectiveFrom"`
	Policy        Policy `json:"policy"`
}
type Slot struct {
	Weekday int    `json:"weekday"`
	Start   string `json:"start"`
	End     string `json:"end"`
}
type Segment struct {
	Start time.Time `json:"start"`
	End   time.Time `json:"end"`
}
type Schedule struct {
	ID         string `json:"id"`
	EmployeeID string `json:"employeeId"`
	LocationID string `json:"locationId"`
	From       string `json:"from"`
	To         string `json:"to"`
	Slots      []Slot `json:"slots"`
}
type Mark struct {
	Kind      string    `json:"kind"`
	At        time.Time `json:"at"`
	Latitude  *float64  `json:"latitude,omitempty"`
	Longitude *float64  `json:"longitude,omitempty"`
	Accuracy  *float64  `json:"accuracy,omitempty"`
}
type Revision struct {
	Action      string    `json:"action"`
	Actor       string    `json:"actor"`
	At          time.Time `json:"at"`
	Reason      string    `json:"reason"`
	Original    []Mark    `json:"original"`
	Corrected   []Mark    `json:"corrected"`
	Justified   bool      `json:"justified"`
	PaidAbsence bool      `json:"paidAbsence"`
}
type Journey struct {
	ScheduleID     string     `json:"scheduleId"`
	ID             string     `json:"id"`
	EmployeeID     string     `json:"employeeId"`
	EmployeeName   string     `json:"employeeName"`
	EmployeeUserID string     `json:"-"`
	LocationID     string     `json:"locationId"`
	LocationName   string     `json:"locationName"`
	Date           string     `json:"date"`
	Kind           string     `json:"kind"`
	Activity       string     `json:"activity"`
	AgreedAmount   int64      `json:"agreedAmount"`
	Segments       []Segment  `json:"segments"`
	Marks          []Mark     `json:"marks"`
	Revisions      []Revision `json:"revisions"`
	Justified      bool       `json:"justified"`
	PaidAbsence    bool       `json:"paidAbsence"`
	Justification  string     `json:"justification"`
	Validated      bool       `json:"validated"`
	Cancelled      bool       `json:"cancelled"`
	Holiday        string     `json:"holiday"`
	Unscheduled    bool       `json:"unscheduled"`
	Policy         Policy     `json:"policy"`
	Terms          Terms      `json:"terms"`
}
type Calculation struct {
	Status           string   `json:"status"`
	ShiftStatus      string   `json:"shiftStatus"`
	PlannedMinutes   int      `json:"plannedMinutes"`
	EffectiveMinutes int      `json:"effectiveMinutes"`
	BreakMinutes     int      `json:"breakMinutes"`
	LateMinutes      int      `json:"lateMinutes"`
	BeyondTolerance  int      `json:"beyondTolerance"`
	EarlyMinutes     int      `json:"earlyMinutes"`
	ExtraMinutes     int      `json:"extraMinutes"`
	Incidents        []string `json:"incidents"`
	NextActions      []Option `json:"nextActions"`
}

func minutes(d time.Duration) int { return int(d / time.Minute) }
func overlap(a, b, c, d time.Time) time.Duration {
	if c.After(a) {
		a = c
	}
	if d.Before(b) {
		b = d
	}
	if b.Before(a) {
		return 0
	}
	return b.Sub(a)
}
func EffectiveMarks(j Journey) []Mark {
	if len(j.Revisions) > 0 {
		return j.Revisions[len(j.Revisions)-1].Corrected
	}
	return j.Marks
}
func ValidateSequence(marks []Mark, breakMode string) error {
	state := "out"
	var prev time.Time
	for _, m := range marks {
		if !prev.IsZero() && !m.At.After(prev) {
			return fmt.Errorf("Las horas deben ser estrictamente crecientes.")
		}
		prev = m.At
		switch m.Kind {
		case "entry":
			if state != "out" {
				return fmt.Errorf("Ya existe una entrada sin salida.")
			}
			state = "in"
		case "break_start":
			if state != "in" || breakMode != "marked" {
				return fmt.Errorf("El descanso no está habilitado en esta secuencia.")
			}
			state = "break"
		case "break_end":
			if state != "break" {
				return fmt.Errorf("No hay un descanso por finalizar.")
			}
			state = "in"
		case "exit":
			if state != "in" {
				return fmt.Errorf("Registra la entrada o finaliza el descanso antes de salir.")
			}
			state = "out"
		default:
			return fmt.Errorf("El tipo de marcación no es válido.")
		}
	}
	return nil
}
func Calculate(j Journey, now time.Time) Calculation {
	c := Calculation{Status: "pending", ShiftStatus: "scheduled", Incidents: []string{}, NextActions: []Option{}}
	if j.Cancelled {
		c.Status = "cancelled"
		c.ShiftStatus = "cancelled"
		return c
	}
	if len(j.Segments) == 0 {
		return c
	}
	seg := j.Segments
	start, end := seg[0].Start, seg[len(seg)-1].End
	for _, s := range seg {
		c.PlannedMinutes += minutes(s.End.Sub(s.Start))
	}
	if j.Policy.BreakMode == "fixed" && j.Policy.FixedBreakMinutes != nil {
		c.PlannedMinutes = max(0, c.PlannedMinutes-*j.Policy.FixedBreakMinutes)
	}
	marks := EffectiveMarks(j)
	state := "out"
	var entry, rest, first, last time.Time
	var total, extra time.Duration
	add := func(a, b time.Time) {
		for _, s := range seg {
			total += overlap(a, b, s.Start, s.End)
		}
		if b.After(end) {
			x := a
			if x.Before(end) {
				x = end
			}
			extra += b.Sub(x)
		}
	}
	for _, m := range marks {
		switch m.Kind {
		case "entry":
			entry = m.At
			if first.IsZero() {
				first = m.At
			}
			state = "in"
		case "break_start":
			add(entry, m.At)
			rest = m.At
			state = "break"
		case "break_end":
			c.BreakMinutes += minutes(m.At.Sub(rest))
			entry = m.At
			state = "in"
		case "exit":
			add(entry, m.At)
			last = m.At
			state = "out"
		}
	}
	if len(marks) > 0 {
		c.Status = "on_time"
		c.ShiftStatus = "in_progress"
		c.LateMinutes = max(0, minutes(first.Sub(start)))
		if j.Policy.ToleranceMinutes != nil {
			c.BeyondTolerance = max(0, c.LateMinutes-*j.Policy.ToleranceMinutes)
		}
		if c.BeyondTolerance > 0 {
			c.Status = "late"
		}
	}
	if state == "out" && len(marks) > 0 {
		c.EarlyMinutes = max(0, minutes(end.Sub(last)))
		if !last.Before(seg[len(seg)-1].Start) {
			c.ShiftStatus = "finished"
		}
	}
	if j.Policy.BreakMode == "fixed" && j.Policy.FixedBreakMinutes != nil && len(marks) > 0 {
		c.BreakMinutes = *j.Policy.FixedBreakMinutes
		total = max(time.Duration(0), total-time.Duration(c.BreakMinutes)*time.Minute)
	}
	c.ExtraMinutes = minutes(extra)
	c.EffectiveMinutes = minutes(total) + c.ExtraMinutes
	if !now.Before(end) && len(marks) == 0 {
		c.Status = "absent"
		c.ShiftStatus = "review"
		c.Incidents = append(c.Incidents, "Jornada sin entrada")
	}
	if !now.Before(end) && state != "out" {
		c.Status = "incomplete"
		c.ShiftStatus = "review"
		if state == "break" {
			c.Incidents = append(c.Incidents, "Descanso sin retorno")
		} else {
			c.Incidents = append(c.Incidents, "Entrada sin salida")
		}
	}
	if j.Justified {
		c.Status = "justified"
	}
	for _, r := range j.Revisions {
		if r.Action == "correct" {
			c.Status = "corrected"
		}
	}
	if j.Unscheduled {
		c.PlannedMinutes = 0
		c.LateMinutes = 0
		c.BeyondTolerance = 0
		c.EarlyMinutes = 0
		c.ExtraMinutes = 0
		if state == "out" && len(marks) > 0 {
			c.ShiftStatus = "finished"
		}
		c.Incidents = append(c.Incidents, "Trabajo en feriado no programado")
		if !j.Validated {
			c.ShiftStatus = "review"
		}
	}
	if !j.Terms.Active {
		c.Incidents = append(c.Incidents, "Colaborador inactivo: resolver programación")
	}
	if !j.Validated && c.ExtraMinutes > 0 {
		c.Incidents = append(c.Incidents, "Horas adicionales pendientes de validación")
	}
	if j.Holiday != "" && j.Policy.HolidayHourlyRate == nil {
		c.Incidents = append(c.Incidents, "Feriado pendiente de valorización")
	}
	if j.Terms.Active && !now.Before(start) {
		if state == "in" {
			if j.Policy.BreakMode == "marked" {
				c.NextActions = append(c.NextActions, Option{"break_start", "Iniciar descanso"})
			}
			c.NextActions = append(c.NextActions, Option{"exit", "Marcar salida"})
		} else if state == "break" {
			c.NextActions = append(c.NextActions, Option{"break_end", "Finalizar descanso"})
		} else if len(marks) == 0 && now.Before(end) {
			for _, s := range seg {
				if !now.Before(s.Start) && now.Before(s.End) {
					c.NextActions = append(c.NextActions, Option{"entry", "Marcar entrada"})
					break
				}
			}
		} else if len(marks) > 0 && now.Before(end) {
			for _, s := range seg {
				if last.Before(s.Start) && !now.Before(s.Start) && now.Before(s.End) {
					c.NextActions = append(c.NextActions, Option{"entry", "Marcar entrada"})
					break
				}
			}
		}
	}
	return c
}
func ValidatePosition(lat, lon, accuracy, localLat, localLon float64, p Policy) error {
	if p.RadiusMeters == nil || p.MaxAccuracyMeters == nil {
		return fmt.Errorf("Configura el radio GPS y la precisión máxima antes de marcar.")
	}
	if math.IsNaN(lat) || math.IsNaN(lon) || math.IsNaN(accuracy) || math.IsInf(lat, 0) || math.IsInf(lon, 0) || math.IsInf(accuracy, 0) || lat < -90 || lat > 90 || lon < -180 || lon > 180 || accuracy <= 0 {
		return fmt.Errorf("La ubicación recibida no es válida.")
	}
	if accuracy > *p.MaxAccuracyMeters {
		return fmt.Errorf("La precisión GPS es insuficiente (%.0f m). Intenta obtener una ubicación más precisa.", accuracy)
	}
	rad := math.Pi / 180
	dlat := (lat - localLat) * rad
	dlon := (lon - localLon) * rad
	a := math.Sin(dlat/2)*math.Sin(dlat/2) + math.Cos(lat*rad)*math.Cos(localLat*rad)*math.Sin(dlon/2)*math.Sin(dlon/2)
	distance := 6371000 * 2 * math.Atan2(math.Sqrt(a), math.Sqrt(max(0, 1-a)))
	if distance+accuracy > *p.RadiusMeters {
		return fmt.Errorf("No se confirma ubicación dentro del radio del local (distancia %.0f m; precisión %.0f m).", distance, accuracy)
	}
	return nil
}
func Expand(date string, slots []Slot, zone *time.Location) ([]Segment, error) {
	day, err := time.ParseInLocation("2006-01-02", date, zone)
	if err != nil {
		return nil, err
	}
	out := []Segment{}
	for _, s := range slots {
		if s.Weekday != int(day.Weekday()) {
			continue
		}
		a, e := time.ParseInLocation("2006-01-02 15:04", date+" "+s.Start, zone)
		if e != nil {
			return nil, e
		}
		b, e := time.ParseInLocation("2006-01-02 15:04", date+" "+s.End, zone)
		if e != nil {
			return nil, e
		}
		if !b.After(a) {
			b = b.AddDate(0, 0, 1)
		}
		out = append(out, Segment{a, b})
	}
	sort.Slice(out, func(i, k int) bool { return out[i].Start.Before(out[k].Start) })
	for i := 1; i < len(out); i++ {
		if out[i].Start.Before(out[i-1].End) {
			return nil, fmt.Errorf("Los tramos del día se superponen.")
		}
	}
	return out, nil
}

type Estimate struct {
	Habitual    int64    `json:"habitual"`
	Adjustments int64    `json:"adjustments"`
	Additional  int64    `json:"additional"`
	Eventual    int64    `json:"eventual"`
	Total       int64    `json:"total"`
	Pending     []string `json:"pending"`
}

func EstimateJourneys(all []Journey, e Employee, local, from, to string, now time.Time) Estimate {
	out := Estimate{Pending: []string{}}
	monthlyTotal, monthlyLocal := 0, 0
	monthlyConfigured := true
	for _, j := range all {
		if j.Cancelled || j.EmployeeID != e.ID || j.Date < from || j.Date > to {
			continue
		}
		c := Calculate(j, now)
		if j.Kind == "ordinary" && j.Terms.Mode == "monthly" {
			monthlyTotal += c.PlannedMinutes
			if j.LocationID == local {
				monthlyLocal += c.PlannedMinutes
			}
			if j.Policy.MonthlyRule != "calendar_days" {
				monthlyConfigured = false
			}
		}
		if j.LocationID != local {
			continue
		}
		if j.Kind == "eventual" {
			if j.Holiday != "" && (j.Policy.HolidayHourlyRate == nil || !j.Validated) {
				out.Pending = append(out.Pending, "Feriado pendiente de valorización")
			}
			if j.Validated {
				out.Eventual += j.AgreedAmount
			} else {
				out.Pending = append(out.Pending, "Jornal pendiente de validación")
			}
			continue
		}
		worked := len(EffectiveMarks(j)) > 0 && c.ShiftStatus == "finished"
		paid := j.Justified && j.PaidAbsence
		if c.Status == "incomplete" || c.ShiftStatus == "review" && !j.Justified && !j.Validated {
			out.Pending = append(out.Pending, "Jornada pendiente de revisión")
		}
		regular := max(0, c.EffectiveMinutes-c.ExtraMinutes)
		if paid {
			regular = c.PlannedMinutes
		}
		rate := j.Terms.Rate
		d, _ := time.Parse("2006-01-02", j.Date)
		if r, ok := j.Terms.WeekdayRates[int(d.Weekday())]; ok && j.Terms.Mode == "daily" {
			rate = r
		}
		if j.Terms.Mode == "daily" && (worked || paid) {
			out.Habitual += rate
		}
		if j.Terms.Mode == "hourly" && (worked || paid) {
			out.Habitual += (rate*int64(regular) + 30) / 60
		}
		if c.ExtraMinutes > 0 {
			if j.Policy.ExtraHourlyRate != nil && j.Validated {
				out.Additional += (*j.Policy.ExtraHourlyRate*int64(c.ExtraMinutes) + 30) / 60
			} else {
				out.Pending = append(out.Pending, "Horas adicionales pendientes de valorización")
			}
		}
		if j.Holiday != "" && (worked || j.Unscheduled) {
			if j.Policy.HolidayHourlyRate == nil || !j.Validated {
				out.Pending = append(out.Pending, "Feriado pendiente de valorización")
			} else {
				out.Additional += (*j.Policy.HolidayHourlyRate*int64(regular) + 30) / 60
			}
		}
	}
	start, e1 := time.Parse("2006-01-02", from)
	end, e2 := time.Parse("2006-01-02", to)
	if monthlyLocal > 0 {
		if e1 != nil || e2 != nil || start.Day() != 1 || end.AddDate(0, 0, 1).Day() != 1 || start.Year() != end.Year() || start.Month() != end.Month() || !monthlyConfigured {
			out.Pending = append(out.Pending, "Configura la regla mensual y consulta un mes calendario completo")
		} else {
			days := end.Day()
			var numerator int64
			for d := start; !d.After(end); d = d.AddDate(0, 0, 1) {
				term, ok := e.At(d.Format("2006-01-02"))
				if ok && term.Mode == "monthly" && term.Active {
					numerator += term.Rate
				}
			}
			out.Habitual += (numerator*int64(monthlyLocal) + int64(days*monthlyTotal)/2) / int64(days*monthlyTotal)
			for _, j := range all {
				if j.EmployeeID != e.ID || j.LocationID != local || j.Terms.Mode != "monthly" || j.Kind != "ordinary" || j.Cancelled || j.Date < from || j.Date > to {
					continue
				}
				c := Calculate(j, now)
				if c.Status == "absent" || (j.Justified && !j.PaidAbsence) {
					switch j.Policy.AbsenceRule {
					case "calendar_proration":
						out.Adjustments -= (j.Terms.Rate + int64(days)/2) / int64(days)
					case "none":
					default:
						out.Pending = append(out.Pending, "Ausencia pendiente de tratamiento remunerativo")
					}
				}
			}
		}
	}
	out.Total = max(int64(0), out.Habitual+out.Adjustments+out.Additional+out.Eventual)
	sort.Strings(out.Pending)
	unique := []string{}
	for _, p := range out.Pending {
		if len(unique) == 0 || unique[len(unique)-1] != p {
			unique = append(unique, p)
		}
	}
	out.Pending = unique
	return out
}
