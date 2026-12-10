package application

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/domain"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
	"sort"
	"strings"
	"time"
)

type ScheduleFilter struct {
	Query string
	Page  int
	Size  int
	From  string
	To    string
}

type ScheduleBase struct {
	ObservedAt           time.Time
	Location             Location
	Employees            []domain.Employee
	Policies             []domain.PolicyVersion
	ScheduledEmployeeIDs map[string]bool
}

type ScheduleEmployeeItem struct {
	Employee       domain.Employee `json:"employee"`
	JobTitle       string          `json:"jobTitle"`
	Days           []int           `json:"days"`
	Pattern        string          `json:"pattern"`
	PlannedMinutes int             `json:"plannedMinutes"`
	ShiftsCount    int             `json:"shiftsCount"`
	EventualCount  int             `json:"eventualCount"`
	FirstWeek      string          `json:"firstWeek"`
	StartsFrom     string          `json:"startsFrom"`
}

type SchedulePage struct {
	ObservedAt      time.Time                  `json:"observedAt"`
	Location        Location                   `json:"location"`
	Items           []ScheduleEmployeeItem     `json:"items"`
	Total           int                        `json:"total"`
	Page            int                        `json:"page"`
	PageSize        int                        `json:"pageSize"`
	HasEmployees    bool                       `json:"hasEmployees"`
	ActiveEmployees []domain.Option            `json:"activeEmployees"`
	Policies        []domain.PolicyVersion     `json:"policies"`
	Catalogs        map[string][]domain.Option `json:"catalogs"`
}

var scheduleWeekdayOrder = []int{1, 2, 3, 4, 5, 6, 0}

func mondayOf(date string) string {
	d, err := time.Parse("2006-01-02", date)
	if err != nil {
		return date
	}
	offset := (int(d.Weekday()) + 6) % 7
	return d.AddDate(0, 0, -offset).Format("2006-01-02")
}

func addCalendarDays(date string, days int) string {
	d, err := time.Parse("2006-01-02", date)
	if err != nil {
		return date
	}
	return d.AddDate(0, 0, days).Format("2006-01-02")
}

func (a *Service) Schedules(ctx context.Context, s Scope, f ScheduleFilter) (SchedulePage, error) {
	var out SchedulePage
	if f.Page < 1 {
		f.Page = 1
	}
	if f.Size < 1 {
		f.Size = 10
	}
	if f.Size > 100 {
		f.Size = 100
	}
	rangeFilter := Filter{From: strings.TrimSpace(f.From), To: strings.TrimSpace(f.To)}
	if rangeFilter.From == "" && rangeFilter.To == "" {
		mon := mondayOf(time.Now().UTC().Format("2006-01-02"))
		rangeFilter.From = mon
		rangeFilter.To = addCalendarDays(mon, 34)
	}
	if err := CheckRange(rangeFilter); err != nil {
		return out, err
	}
	all := a.permitted(ctx, s, "attendance.read")
	p := "attendance.self"
	if all {
		p = "attendance.read"
	}
	if err := a.guard(ctx, s, p); err != nil {
		return out, err
	}
	canManage := a.permitted(ctx, s, "attendance.manage")

	tx, err := a.work.Begin(ctx, unitofwork.Options{ReadOnly: true, RepeatableRead: true})
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	ctx = tx.Context()

	base, err := a.repo.ScheduleBase(ctx, s, rangeFilter, all)
	if err != nil {
		return out, err
	}

	zone, err := time.LoadLocation(base.Location.Timezone)
	if err != nil {
		zone = time.UTC
	}
	today := base.ObservedAt.In(zone).Format("2006-01-02")
	currentWeek := mondayOf(today)

	out = SchedulePage{
		ObservedAt:      base.ObservedAt,
		Location:        base.Location,
		Items:           []ScheduleEmployeeItem{},
		Page:            f.Page,
		PageSize:        f.Size,
		ActiveEmployees: []domain.Option{},
		Policies:        []domain.PolicyVersion{},
		Catalogs:        catalogs(),
	}

	if all {
		for _, v := range base.Policies {
			if v.LocationID == "" || v.LocationID == s.LocationID {
				out.Policies = append(out.Policies, v)
			}
		}
	}

	query := strings.ToLower(strings.TrimSpace(f.Query))
	type candidate struct {
		emp   domain.Employee
		terms domain.Terms
	}
	filtered := make([]candidate, 0, len(base.Employees))
	for _, e := range base.Employees {
		terms, hasTerms := e.At(today)
		hasScheduled := base.ScheduledEmployeeIDs[e.ID]
		if !canManage {
			inLocal := (hasTerms && terms.LocationID == s.LocationID) || hasScheduled
			if !inLocal {
				continue
			}
		}
		latestActive := len(e.Terms) > 0 && e.Terms[len(e.Terms)-1].Active
		if canManage && ((hasTerms && terms.Active) || latestActive) {
			out.ActiveEmployees = append(out.ActiveEmployees, domain.Option{Value: e.ID, Label: e.Name})
		}
		if !(hasTerms && terms.Active) && !hasScheduled {
			continue
		}
		out.HasEmployees = true
		if !all {
			e.Terms = []domain.Terms{}
			if hasTerms {
				e.Terms = append(e.Terms, terms)
			}
		}
		if query != "" {
			nameMatch := strings.Contains(strings.ToLower(e.Name), query)
			titleMatch := strings.Contains(strings.ToLower(terms.JobTitle), query)
			if !nameMatch && !titleMatch {
				continue
			}
		}
		filtered = append(filtered, candidate{emp: e, terms: terms})
	}

	out.Total = len(filtered)
	start := (f.Page - 1) * f.Size
	if start > out.Total {
		start = out.Total
	}
	end := start + f.Size
	if end > out.Total {
		end = out.Total
	}
	pageSlice := filtered[start:end]

	journeysByEmployee := map[string][]domain.Journey{}
	if len(pageSlice) > 0 {
		ids := make([]string, 0, len(pageSlice))
		for _, c := range pageSlice {
			ids = append(ids, c.emp.ID)
		}
		journeys, err := a.repo.JourneysForEmployees(ctx, s, rangeFilter, ids)
		if err != nil {
			return out, err
		}
		for _, j := range journeys {
			j.Policy = PolicyAt(base.Policies, j.LocationID, j.Date)
			journeysByEmployee[j.EmployeeID] = append(journeysByEmployee[j.EmployeeID], j)
		}
	}

	for _, c := range pageSlice {
		empJourneys := journeysByEmployee[c.emp.ID]
		item := summarizeEmployeeSchedule(c.emp, c.terms.JobTitle, empJourneys, currentWeek, zone, base.ObservedAt)
		out.Items = append(out.Items, item)
	}

	if err := tx.Commit(ctx); err != nil {
		return out, err
	}
	return out, nil
}

func summarizeEmployeeSchedule(e domain.Employee, jobTitle string, allRows []domain.Journey, currentWeek string, zone *time.Location, observedAt time.Time) ScheduleEmployeeItem {
	item := ScheduleEmployeeItem{
		Employee:  e,
		JobTitle:  jobTitle,
		Days:      []int{},
		FirstWeek: currentWeek,
	}
	if len(allRows) == 0 {
		return item
	}
	dates := make([]string, 0, len(allRows))
	for _, j := range allRows {
		if !j.Cancelled {
			dates = append(dates, j.Date)
		}
	}
	if len(dates) == 0 {
		return item
	}
	sort.Strings(dates)

	currentEnd := addCalendarDays(currentWeek, 6)
	refWeek := ""
	for _, d := range dates {
		if d >= currentWeek && d <= currentEnd {
			refWeek = currentWeek
			break
		}
	}
	if refWeek == "" {
		refWeek = mondayOf(dates[0])
		if refWeek > currentWeek {
			item.StartsFrom = dates[0]
		}
	}
	item.FirstWeek = refWeek
	refEnd := addCalendarDays(refWeek, 6)

	daySet := map[int]bool{}
	patterns := map[string]bool{}
	var singlePattern string
	for _, j := range allRows {
		if j.Cancelled || j.Date < refWeek || j.Date > refEnd {
			continue
		}
		item.ShiftsCount++
		if j.Kind == "eventual" {
			item.EventualCount++
		} else if len(j.Segments) > 0 {
			parts := make([]string, 0, len(j.Segments))
			for _, seg := range j.Segments {
				parts = append(parts, seg.Start.In(zone).Format("15:04")+"–"+seg.End.In(zone).Format("15:04"))
			}
			pat := strings.Join(parts, " · ")
			patterns[pat] = true
			singlePattern = pat
		}
		if d, err := time.Parse("2006-01-02", j.Date); err == nil {
			daySet[int(d.Weekday())] = true
		}
		item.PlannedMinutes += domain.Calculate(j, observedAt).PlannedMinutes
	}
	for _, wd := range scheduleWeekdayOrder {
		if daySet[wd] {
			item.Days = append(item.Days, wd)
		}
	}
	if len(patterns) == 1 {
		item.Pattern = singlePattern
	} else if len(patterns) > 1 {
		item.Pattern = "Horario variable"
	}
	return item
}
