// Package contracts publishes the mailing capability for other modules.
// Delivery is best effort: a failed email never blocks the caller's use case.
package contracts

import "context"

// SignupWelcome asks for the registration welcome of a newly created user.
type SignupWelcome struct {
	Name, Email, Organization string
}

// OpsAlert notifies platform staff that a critical condition is met.
type OpsAlert struct {
	Condition, Detail string
}

// Sender is the published mailing capability. Implementations enqueue the
// message; they only fail on malformed input or storage problems, and skips
// caused by switches or the kill-switch are logged, not returned.
type Sender interface {
	SendSignup(ctx context.Context, in SignupWelcome) error
	SendOpsAlert(ctx context.Context, in OpsAlert) error
}
