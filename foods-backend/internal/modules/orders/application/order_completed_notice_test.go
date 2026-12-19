package application

import (
	"context"
	"testing"

	noticecontracts "github.com/foods-platform/foods-backend/internal/modules/notifications/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/orders/domain"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

type completionNoticeRepo struct {
	OrderRepository
	closed     bool
	recipients []domain.SendRecipient
}

func (r *completionNoticeRepo) CompleteDeliveredAccount(context.Context, scope, string) (bool, error) {
	return r.closed, nil
}

func (r *completionNoticeRepo) ConciergeOrderRecipients(context.Context, scope, string) ([]domain.SendRecipient, error) {
	return r.recipients, nil
}

type completionNoticeSink struct {
	customer []noticecontracts.CustomerNotice
}

func (s *completionNoticeSink) Publish(context.Context, requestscope.Scope, noticecontracts.Notice) error {
	return nil
}

func (s *completionNoticeSink) PublishCustomer(_ context.Context, _ requestscope.Scope, in noticecontracts.CustomerNotice) error {
	s.customer = append(s.customer, in)
	return nil
}

func TestCompleteDeliveredAccountNotifiesConciergeConversationsOnlyWhenClosed(t *testing.T) {
	s := scope{OrganizationID: "org-1", LocationID: "loc-1"}
	recipients := []domain.SendRecipient{
		{ConversationID: "conv-web", Phone: "", Key: "conv-web"},
		{ConversationID: "conv-wa", Phone: "51911111111", Key: "conv-wa"},
	}

	sink := &completionNoticeSink{}
	openApp := New(&completionNoticeRepo{closed: false, recipients: recipients}, nil, nil, nil).WithNotices(sink)
	closed, err := openApp.CompleteDeliveredAccount(context.Background(), s, "ord-1")
	if err != nil || closed {
		t.Fatalf("closed=%v err=%v", closed, err)
	}
	if len(sink.customer) != 0 {
		t.Fatalf("unclosed order must not publish completion notices: %+v", sink.customer)
	}

	closedApp := New(&completionNoticeRepo{closed: true, recipients: recipients}, nil, nil, nil).WithNotices(sink)
	closed, err = closedApp.CompleteDeliveredAccount(context.Background(), s, "ord-1")
	if err != nil || !closed {
		t.Fatalf("closed=%v err=%v", closed, err)
	}
	if len(sink.customer) != 2 {
		t.Fatalf("expected 2 completion notices, got %+v", sink.customer)
	}
	if sink.customer[0].Kind != "order_completed" || sink.customer[0].ConversationID != "conv-web" || sink.customer[0].DedupeKey != "conv-web" {
		t.Fatalf("unexpected web completion notice: %+v", sink.customer[0])
	}
	if sink.customer[1].Kind != "order_completed" || sink.customer[1].ConversationID != "conv-wa" || sink.customer[1].CustomerPhone != "51911111111" {
		t.Fatalf("unexpected wa completion notice: %+v", sink.customer[1])
	}
}

func TestNoticeCancelledNotifiesAllConciergeConversations(t *testing.T) {
	s := scope{OrganizationID: "org-1", LocationID: "loc-1"}
	recipients := []domain.SendRecipient{
		{ConversationID: "conv-web", Phone: "", Key: "conv-web"},
		{ConversationID: "conv-wa", Phone: "51911111111", Key: "conv-wa"},
	}

	sink := &completionNoticeSink{}
	app := New(&completionNoticeRepo{recipients: recipients}, nil, nil, nil).WithNotices(sink)
	if err := app.noticeCancelled(context.Background(), s, "ord-1"); err != nil {
		t.Fatalf("noticeCancelled error: %v", err)
	}
	if len(sink.customer) != 2 {
		t.Fatalf("expected 2 cancellation notices, got %+v", sink.customer)
	}
	if sink.customer[0].Kind != "order_cancelled" || sink.customer[0].ConversationID != "conv-web" || sink.customer[0].DedupeKey != "conv-web" {
		t.Fatalf("unexpected web cancellation notice: %+v", sink.customer[0])
	}
	if sink.customer[1].Kind != "order_cancelled" || sink.customer[1].ConversationID != "conv-wa" || sink.customer[1].CustomerPhone != "51911111111" {
		t.Fatalf("unexpected wa cancellation notice: %+v", sink.customer[1])
	}
}
