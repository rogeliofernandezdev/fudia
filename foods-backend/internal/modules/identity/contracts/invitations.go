package contracts

import "context"

// PendingPasswordHash represents a provisioned account with no usable password.
const PendingPasswordHash = "!activation_pending"

type Invitation struct {
	UserID, Name, Email, Organization string
}

// EmailInviter queues an activation link within the caller's provisioning transaction.
type EmailInviter interface {
	Invite(context.Context, Invitation) error
}
