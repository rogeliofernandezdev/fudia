package application

import (
	"context"
	"errors"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/einvoicing/domain"
	"github.com/foods-platform/foods-backend/internal/modules/einvoicing/ports"
)

type processRepo struct {
	Repository
	failed    string
	completed *ports.Result
	files     int
}

func (r *processRepo) ClaimDocument(context.Context, string) (ClaimedDocument, bool, error) {
	return ClaimedDocument{ProcessingToken: "token", Provider: "unconfirmed", Attempts: 1, Document: ports.Document{ID: "doc", Environment: domain.EnvironmentProduction}}, true, nil
}
func (r *processRepo) DocumentCredentials(context.Context, string, string, string) (SealedCredentials, bool, error) {
	return SealedCredentials{}, false, nil
}
func (r *processRepo) SaveFiles(_ context.Context, _, _, _, _ string, files []ports.File) error {
	r.files += len(files)
	return nil
}
func (r *processRepo) FailDocument(_ context.Context, _, _, message string, _ int) error {
	r.failed = message
	return nil
}
func (r *processRepo) CompleteDocument(_ context.Context, _, _ string, result ports.Result) error {
	r.completed = &result
	return nil
}

type unconfirmedProvider struct{ err error }

func (unconfirmedProvider) Key() string                               { return "unconfirmed" }
func (unconfirmedProvider) Label() string                             { return "Proveedor" }
func (unconfirmedProvider) TestOnly() bool                            { return false }
func (unconfirmedProvider) CredentialFields() []ports.CredentialField { return nil }
func (unconfirmedProvider) RequiresCredentials(string) bool           { return false }
func (unconfirmedProvider) ValidateCredentials(string, map[string]string) (map[string]string, error) {
	return nil, nil
}
func (p unconfirmedProvider) Issue(context.Context, ports.Document) (ports.Result, error) {
	return ports.Result{DigestValue: "digest", Files: []ports.File{{Kind: "xml", Content: []byte("<xml/>")}}}, p.err
}

// A provider that may already hold the document (SUNAT 1033 without CDR)
// leaves it retryable with its explanation; it is never completed as REJECTED.
func TestProcessKeepsUnconfirmedDocumentsRetryable(t *testing.T) {
	cases := map[string]struct {
		err  error
		want string
	}{
		"unconfirmed": {err: &ports.UnconfirmedError{Message: "SUNAT ya tiene registrado este comprobante (código 1033)", Err: errors.New("timeout")}, want: "SUNAT ya tiene registrado este comprobante (código 1033)"},
		"temporary":   {err: errors.New("connection reset"), want: "No se pudo confirmar la respuesta del proveedor. Reintenta el mismo comprobante."},
	}
	for name, c := range cases {
		repo := &processRepo{}
		documents := NewDocuments(repo, nil, nil, nil, nil, ports.NewRegistry().WithProvider(unconfirmedProvider{err: c.err}))
		if err := documents.Process(context.Background(), "doc"); err != nil {
			t.Fatalf("%s: %v", name, err)
		}
		if repo.completed != nil || repo.failed != c.want || repo.files != 1 {
			t.Fatalf("%s: completed=%+v failed=%q files=%d", name, repo.completed, repo.failed, repo.files)
		}
	}
}
