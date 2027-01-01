// Package contracts publishes the mailing capability for other modules.
// Delivery is asynchronous: the caller only enqueues, and a failed delivery
// never reaches the caller's use case.
package contracts

import (
	"context"
	"time"
)

type PasswordLink struct {
	Name, Email, Organization, Token string
	Activation                       bool
	ExpiresAt                        time.Time
}

// PasswordLinkSender separates readiness (including the catalog switch) from
// enqueue so identity can persist the link and message in the same transaction.
type PasswordLinkSender interface {
	PasswordLinksAvailable(context.Context, bool) (bool, error)
	QueuePasswordLink(context.Context, PasswordLink) error
}

// SignupWelcome asks for the registration welcome of a newly created user.
type SignupWelcome struct {
	Name, Email, Organization string
}

// OpsAlert notifies platform staff that a critical condition is met, or with
// Resolved that a previously notified condition cleared.
type OpsAlert struct {
	Condition, Detail string
	Resolved          bool
}

// Sender is the published mailing capability. Implementations enqueue the
// message; they only fail on malformed input or storage problems, and skips
// caused by switches or the kill-switch are logged, not returned. When ctx
// carries the caller's transaction, the message commits or rolls back with it.
type Sender interface {
	SendSignup(ctx context.Context, in SignupWelcome) error
	SendOpsAlert(ctx context.Context, in OpsAlert) error
}
