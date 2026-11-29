package observability

import (
	"errors"
	"fmt"
	"strings"
	"testing"

	"github.com/jackc/pgx/v5/pgconn"
)

func TestErrorAttributesNeverIncludeRawMessagesOrDatabaseDetails(t *testing.T) {
	for _, err := range []error{
		errors.New("postgres://user:private-password@host/database"),
		&pgconn.PgError{Code: "23505", Message: "private-password", Detail: "Key (email)=(private@example.test)", Where: "token=private-token", InternalQuery: "SELECT secret"},
	} {
		attrs := fmt.Sprint(ErrorAttrs(err))
		for _, s := range []string{"private-password", "private@example.test", "private-token", "SELECT secret"} {
			if strings.Contains(attrs, s) {
				t.Fatalf("sensitive error: %s", attrs)
			}
		}
	}
}
