package application

import "context"

// Operational projections contain counters and technical references only.
// They never associate detected payments or change financial documents.
type OperationalMetric struct {
	Name, Queue string
	Value       float64
}
type ReconciliationItem struct {
	Kind           string `json:"kind"`
	ID             string `json:"id"`
	OrganizationID string `json:"organizationId"`
	LocationID     string `json:"locationId"`
}
type OperationsRepository interface {
	OperationalMetrics(context.Context) ([]OperationalMetric, error)
	ReconciliationCandidates(context.Context) ([]ReconciliationItem, error)
}
type OperationalReports struct{ repository OperationsRepository }

func NewOperationalReports(repository OperationsRepository) *OperationalReports {
	return &OperationalReports{repository}
}
func (a *OperationalReports) Metrics(ctx context.Context) ([]OperationalMetric, error) {
	return a.repository.OperationalMetrics(ctx)
}
func (a *OperationalReports) Reconciliation(ctx context.Context) ([]ReconciliationItem, error) {
	return a.repository.ReconciliationCandidates(ctx)
}
