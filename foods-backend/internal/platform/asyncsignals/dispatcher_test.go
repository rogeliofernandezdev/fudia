package asyncsignals

import (
	"context"
	"errors"
	"testing"
)

func TestFanoutAttemptsOtherPublishersAndRetainsAllFailures(t *testing.T) {
	first, last := errors.New("first unavailable"), errors.New("last unavailable")
	calls := 0
	fanout := Fanout{
		SenderFunc(func(context.Context, []Signal) error { calls++; return first }),
		SenderFunc(func(context.Context, []Signal) error { calls++; return nil }),
		SenderFunc(func(context.Context, []Signal) error { calls++; return last }),
	}
	err := fanout.Send(context.Background(), []Signal{{ID: "stable-signal"}})
	if calls != 3 || !errors.Is(err, first) || !errors.Is(err, last) {
		t.Fatalf("publishers were blocked or failures lost: calls=%d err=%v", calls, err)
	}
}
