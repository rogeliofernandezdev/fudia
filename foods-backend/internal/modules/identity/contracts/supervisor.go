package contracts

import (
	"context"

	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

// SupervisorAuthorizer verifies a supervisor's credentials within the caller's
// organization and location without creating a session.
type SupervisorAuthorizer interface {
	AuthorizeSupervisor(ctx context.Context, s requestscope.Scope, email, password, permission string) (string, error)
}
