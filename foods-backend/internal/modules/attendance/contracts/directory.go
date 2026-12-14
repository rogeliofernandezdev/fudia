package contracts

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type Option struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

type EmploymentTerms struct {
	EffectiveFrom string        `json:"effectiveFrom"`
	JobTitle      string        `json:"jobTitle"`
	LocationID    string        `json:"locationId"`
	Active        bool          `json:"active"`
	Mode          string        `json:"mode"`
	Rate          int64         `json:"rate"`
	WeekdayRates  map[int]int64 `json:"weekdayRates"`
}

type EmploymentRecord struct {
	Active   bool              `json:"active"`
	ID       string            `json:"id"`
	Document string            `json:"document"`
	Name     string            `json:"name"`
	Contact  string            `json:"contact"`
	UserID   string            `json:"userId"`
	Terms    []EmploymentTerms `json:"terms"`
}

type BasicPerson struct {
	Name, Document, Contact, UserID string
	Active                          bool
}
type BasicDirectory interface {
	SavePersonInTx(context.Context, requestscope.Scope, string, BasicPerson) (string, error)
}

type DirectorySnapshot struct {
	Enabled   bool
	Today     string
	Employees []EmploymentRecord
	Catalogs  map[string][]Option
}

// Directory expone las fichas laborales de Asistencias para la pantalla unificada
// de Personal y roles sin acoplar implementaciones entre módulos.
type Directory interface {
	Directory(ctx context.Context, s requestscope.Scope) (DirectorySnapshot, error)
	SaveEmployeeInTx(ctx context.Context, s requestscope.Scope, id string, in EmploymentRecord) (string, error)
	SetEmployeeActiveInTx(ctx context.Context, s requestscope.Scope, id string, active bool) error
}
