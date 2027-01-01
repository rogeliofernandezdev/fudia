package domain

type StaffCatalogOption struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

type StaffEmploymentTerms struct {
	EffectiveFrom string        `json:"effectiveFrom"`
	JobTitle      string        `json:"jobTitle"`
	LocationID    string        `json:"locationId"`
	Active        bool          `json:"active"`
	Mode          string        `json:"mode"`
	Rate          int64         `json:"rate"`
	WeekdayRates  map[int]int64 `json:"weekdayRates"`
}

type StaffEmploymentRecord struct {
	Active   bool                   `json:"active"`
	ID       string                 `json:"id"`
	Document string                 `json:"document"`
	Name     string                 `json:"name"`
	Contact  string                 `json:"contact"`
	UserID   string                 `json:"userId"`
	Terms    []StaffEmploymentTerms `json:"terms"`
}

// StaffMember representa a un integrante del equipo en la pantalla unificada
// «Personal y roles»: puede tener acceso a FudIA, ficha laboral en Asistencias
// o ambos vinculados 1 a 1.
type StaffMember struct {
	ID            string                 `json:"id"`
	UserID        string                 `json:"userId,omitempty"`
	EmployeeID    string                 `json:"employeeId,omitempty"`
	HasAccess     bool                   `json:"hasAccess"`
	FullName      string                 `json:"fullName"`
	Email         string                 `json:"email,omitempty"`
	Active        bool                   `json:"active"`
	PlatformAdmin bool                   `json:"platformAdmin"`
	Assignments   []UserAssignment       `json:"assignments"`
	Manageable    bool                   `json:"manageable"`
	Employment    *StaffEmploymentRecord `json:"employment,omitempty"`
}

type StaffPage struct {
	Items             []StaffMember                   `json:"items"`
	Total             int                             `json:"total"`
	Page              int                             `json:"page"`
	PageSize          int                             `json:"pageSize"`
	AttendanceEnabled bool                            `json:"attendanceEnabled"`
	Today             string                          `json:"today,omitempty"`
	Catalogs          map[string][]StaffCatalogOption `json:"catalogs,omitempty"`
}

type StaffAccessInput struct {
	SendActivationEmail bool             `json:"sendActivationEmail"`
	Email               string           `json:"email"`
	Password            string           `json:"password"`
	Assignments         []UserAssignment `json:"assignments"`
}

type StaffEmploymentInput struct {
	Document      string        `json:"document"`
	Contact       string        `json:"contact"`
	JobTitle      string        `json:"jobTitle"`
	LocationID    string        `json:"locationId"`
	Active        bool          `json:"active"`
	Mode          string        `json:"mode"`
	Rate          int64         `json:"rate"`
	EffectiveFrom string        `json:"effectiveFrom"`
	WeekdayRates  map[int]int64 `json:"weekdayRates"`
}

type StaffInput struct {
	Person     *StaffPersonInput     `json:"person,omitempty"`
	FullName   string                `json:"fullName"`
	UserID     string                `json:"userId,omitempty"`
	EmployeeID string                `json:"employeeId,omitempty"`
	Access     *StaffAccessInput     `json:"access,omitempty"`
	Employment *StaffEmploymentInput `json:"employment,omitempty"`
}
type StaffPersonInput struct {
	Document string `json:"document"`
	Contact  string `json:"contact"`
	Active   bool   `json:"active"`
}

type StaffSaveResult struct {
	ID         string `json:"id"`
	UserID     string `json:"userId,omitempty"`
	EmployeeID string `json:"employeeId,omitempty"`
}
