// Package livestate publishes authorized API read models as complete live data.
// It never applies business mutations or authorizes an operation for a client.
package livestate

import (
	"context"
	"crypto/sha256"
	"encoding/hex"

	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type admissionKey struct{}
type replayKey struct{}
type Admission struct {
	Scope       requestscope.Scope
	SessionHash []byte
}

func AdmissionFrom(ctx context.Context) *Admission {
	a, _ := ctx.Value(admissionKey{}).(*Admission)
	return a
}

func WithAdmission(ctx context.Context) (context.Context, *Admission) {
	a := &Admission{}
	return context.WithValue(ctx, admissionKey{}, a), a
}
func Admit(ctx context.Context, scope requestscope.Scope, token string) {
	if a, ok := ctx.Value(admissionKey{}).(*Admission); ok {
		hash := sha256.Sum256([]byte(token))
		a.Scope = scope
		a.SessionHash = hash[:]
	}
}

// WithReplay is used only after the composition root revalidates the stored
// session hash and its current organization/local/user against PostgreSQL.
// An HTTP caller cannot supply this context value.
func WithReplay(ctx context.Context) context.Context {
	return context.WithValue(ctx, replayKey{}, true)
}
func IsReplay(ctx context.Context) bool { v, _ := ctx.Value(replayKey{}).(bool); return v }
func UID(hash []byte, s requestscope.Scope) string {
	digest := sha256.Sum256(append(append([]byte{}, hash...), []byte(":"+s.OrganizationID+":"+s.LocationID+":"+s.UserID)...))
	return hex.EncodeToString(digest[:])
}
