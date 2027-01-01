package application

import (
	"context"
	"errors"
	"strings"
	"testing"
	"time"

	"github.com/foods-platform/foods-backend/internal/modules/mailing/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/mailing/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

type fakeSettings struct {
	active map[string]bool
	fail   bool
}

func (f *fakeSettings) Active(_ context.Context, kind string) (bool, error) {
	if f.fail {
		return false, errors.New("db down")
	}
	return f.active[kind], nil
}
func (f *fakeSettings) SetActive(_ context.Context, kind string, active bool) (bool, error) {
	if _, ok := f.active[kind]; !ok {
		return false, nil
	}
	f.active[kind] = active
	return true, nil
}
func (f *fakeSettings) All(_ context.Context) (map[string]bool, error) {
	if f.fail {
		return nil, errors.New("db down")
	}
	return f.active, nil
}

type queuedMessage struct {
	kind, recipient, subject, body string
}

type fakeMessages struct {
	queue     []queuedMessage
	claimed   []domain.ClaimedMessage
	delivered []string
	failed    []failedMark
	released  []string
	// lost simulates a reclaim by another dispatcher: its token is stale.
	lost     map[string]bool
	attempts map[string]int
}

type failedMark struct {
	id        string
	attempts  int
	dead      bool
	lastError string
}

func (f *fakeMessages) Enqueue(_ context.Context, kind, recipient, subject, body string) error {
	f.queue = append(f.queue, queuedMessage{kind, recipient, subject, body})
	return nil
}

// Claim mirrors the repository: each claim consumes an attempt and issues a token.
func (f *fakeMessages) Claim(_ context.Context, limit int, _ time.Duration, _ int) ([]domain.ClaimedMessage, error) {
	batch := f.claimed
	if len(batch) > limit {
		batch = batch[:limit]
	}
	f.claimed = []domain.ClaimedMessage{}
	f.attempts = map[string]int{}
	for index := range batch {
		batch[index].Attempts++
		batch[index].Token = "token-" + batch[index].ID
		f.attempts[batch[index].ID] = batch[index].Attempts
	}
	return batch, nil
}
func (f *fakeMessages) MarkDelivered(_ context.Context, id, _ string) error {
	if f.lost[id] {
		return ErrLeaseLost
	}
	f.delivered = append(f.delivered, id)
	return nil
}
func (f *fakeMessages) MarkFailed(_ context.Context, id, _ string, _ time.Time, lastError string, dead bool) error {
	if f.lost[id] {
		return ErrLeaseLost
	}
	f.failed = append(f.failed, failedMark{id: id, attempts: f.attempts[id], dead: dead, lastError: lastError})
	return nil
}
func (f *fakeMessages) Release(_ context.Context, id, _ string) error {
	f.released = append(f.released, id)
	return nil
}
func (f *fakeMessages) List(context.Context, MessageFilter) (MessagePage, error) {
	return MessagePage{Items: []MessageView{}, Total: 0, Page: 1, PageSize: 20}, nil
}

type fakeTransport struct {
	available bool
	sent      []queuedMessage
	fail      bool
	reject    bool
}

func (f *fakeTransport) Send(_ context.Context, recipient, subject, body string) error {
	if f.reject {
		return domain.ErrRecipientRejected
	}
	if f.fail {
		return errors.New("smtp dial: refused")
	}
	f.sent = append(f.sent, queuedMessage{"", recipient, subject, body})
	return nil
}

func TestDispatchDoesNotRetryPermanentRejection(t *testing.T) {
	messages := &fakeMessages{claimed: []domain.ClaimedMessage{
		{ID: "rejected", Type: domain.TypeSignup, Recipient: "ana@example.test"},
	}}
	service := newTestService(&fakeSettings{}, messages, &fakeTransport{available: true, reject: true}, true)
	if err := service.Dispatch(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(messages.failed) != 1 || !messages.failed[0].dead || messages.failed[0].attempts != 1 {
		t.Fatalf("permanent rejection must end retries: %+v", messages.failed)
	}
}
func (f *fakeTransport) Describe() string { return "fake transport" }
func (f *fakeTransport) Available() bool  { return f.available }

func newTestService(settings *fakeSettings, messages *fakeMessages, transport *fakeTransport, master bool) *Service {
	service := NewService(settings, messages, transport, func() bool { return master }, func() string { return "https://admin.fudia.app" }, func() []string { return []string{"ops@fudia.app"} })
	service.backoff = func(int) time.Duration { return time.Minute }
	service.now = func() time.Time { return time.Unix(0, 0).UTC() }
	return service
}

func TestSendRespectsMasterSwitchAndTypeSwitch(t *testing.T) {
	settings := &fakeSettings{active: map[string]bool{domain.TypeSignup: true, domain.TypePasswordRecovery: true, domain.TypeOpsAlert: true}}
	messages := &fakeMessages{}
	transport := &fakeTransport{available: true}
	// Kill-switch apagado: nada se encola.
	service := newTestService(settings, messages, transport, false)
	if err := service.Send(context.Background(), SendInput{Kind: domain.TypeSignup, Recipient: "ana@fudia.app", Data: map[string]string{"name": "Ana"}}); err != nil {
		t.Fatal(err)
	}
	if len(messages.queue) != 0 {
		t.Fatalf("kill-switch off enqueued %d", len(messages.queue))
	}
	// Switch del tipo apagado: nada se encola.
	service = newTestService(settings, messages, transport, true)
	settings.active[domain.TypeOpsAlert] = false
	if err := service.Send(context.Background(), SendInput{Kind: domain.TypeOpsAlert, Recipient: "ops@fudia.app"}); err != nil {
		t.Fatal(err)
	}
	if len(messages.queue) != 0 {
		t.Fatalf("switch off enqueued %d", len(messages.queue))
	}
	// Todo activo: encola con la plantilla renderizada.
	settings.active[domain.TypeSignup] = true
	if err := service.Send(context.Background(), SendInput{Kind: domain.TypeSignup, Recipient: "Ana@Fudia.APP", Data: map[string]string{"name": "Ana", "organization": "Pollería"}}); err != nil {
		t.Fatal(err)
	}
	if len(messages.queue) != 1 {
		t.Fatalf("expected one enqueued message, got %d", len(messages.queue))
	}
	if messages.queue[0].recipient != "ana@fudia.app" {
		t.Fatalf("recipient=%q", messages.queue[0].recipient)
	}
	if !strings.Contains(messages.queue[0].body, "https://admin.fudia.app") {
		t.Fatalf("signup body missing app link: %q", messages.queue[0].body)
	}
}

func TestSendRejectsInvalidInput(t *testing.T) {
	settings := &fakeSettings{active: map[string]bool{domain.TypeSignup: true}}
	messages := &fakeMessages{}
	service := newTestService(settings, messages, &fakeTransport{available: true}, true)
	if err := service.Send(context.Background(), SendInput{Kind: "newsletter", Recipient: "ana@fudia.app"}); err == nil {
		t.Fatal("uncataloged type must fail")
	}
	if err := service.Send(context.Background(), SendInput{Kind: domain.TypeSignup, Recipient: "not-an-email"}); err == nil {
		t.Fatal("invalid recipient must fail")
	}
	var known *apperror.Error
	var invalid error = service.Send(context.Background(), SendInput{Kind: "newsletter", Recipient: "ana@fudia.app"})
	if !errors.As(invalid, &known) || known.Kind != apperror.Invalid {
		t.Fatalf("expected invalid apperror, got %v", invalid)
	}
}

func TestDispatchDeliversAndRetries(t *testing.T) {
	settings := &fakeSettings{active: map[string]bool{domain.TypeOpsAlert: true}}
	messages := &fakeMessages{claimed: []domain.ClaimedMessage{
		{ID: "one", Type: domain.TypeOpsAlert, Recipient: "ops@fudia.app", Subject: "Fudia · A", Body: "body-a"},
		{ID: "two", Type: domain.TypeOpsAlert, Recipient: "ops@fudia.app", Subject: "Fudia · B", Body: "body-b", Attempts: defaultMaxAttempts - 1},
	}}
	transport := &fakeTransport{available: true, fail: true}
	service := newTestService(settings, messages, transport, true)
	if err := service.Dispatch(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(transport.sent) != 0 || len(messages.delivered) != 0 {
		t.Fatalf("failed transport must not deliver: sent=%d delivered=%v", len(transport.sent), messages.delivered)
	}
	if len(messages.failed) != 2 {
		t.Fatalf("expected both marked failed, got %+v", messages.failed)
	}
	byID := map[string]failedMark{}
	for _, mark := range messages.failed {
		byID[mark.id] = mark
	}
	if byID["one"].attempts != 1 || byID["one"].dead {
		t.Fatalf("one should retry: %+v", byID["one"])
	}
	if !byID["two"].dead {
		t.Fatalf("two exhausted its budget and must be dead: %+v", byID["two"])
	}
	// Con el transporte recuperado, la siguiente tanda se entrega normal.
	transport.fail = false
	messages.claimed = []domain.ClaimedMessage{{ID: "three", Type: domain.TypeOpsAlert, Recipient: "ops@fudia.app", Subject: "Fudia · C", Body: "body-c"}}
	if err := service.Dispatch(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(messages.delivered) != 1 || messages.delivered[0] != "three" {
		t.Fatalf("delivered=%v", messages.delivered)
	}
	// Sin transporte no reclama nada.
	empty := &fakeMessages{claimed: []domain.ClaimedMessage{{ID: "x"}}}
	if err := newTestService(settings, empty, &fakeTransport{available: false}, true).Dispatch(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(empty.delivered) != 0 {
		t.Fatal("unavailable transport must not deliver")
	}
}

func TestSettingsAndToggle(t *testing.T) {
	settings := &fakeSettings{active: map[string]bool{domain.TypeSignup: false, domain.TypePasswordRecovery: true, domain.TypeOpsAlert: true}}
	transport := &fakeTransport{available: true}
	service := newTestService(settings, &fakeMessages{}, transport, true)
	view, err := service.Settings(context.Background())
	if err != nil {
		t.Fatal(err)
	}
	if !view.Enabled || len(view.Items) != 3 {
		t.Fatalf("view=%+v", view)
	}
	if view.Items[0].Type != domain.TypeSignup || view.Items[0].Active {
		t.Fatalf("first item=%+v", view.Items[0])
	}
	if err = service.SetActive(context.Background(), domain.TypeSignup, true); err != nil {
		t.Fatal(err)
	}
	if !settings.active[domain.TypeSignup] {
		t.Fatal("toggle should persist")
	}
	if err = service.SetActive(context.Background(), "newsletter", true); err == nil {
		t.Fatal("uncataloged type must fail")
	}
	emptySettings := &fakeSettings{active: map[string]bool{}}
	if err = newTestService(emptySettings, &fakeMessages{}, transport, true).SetActive(context.Background(), domain.TypeSignup, false); err == nil {
		t.Fatal("missing row must fail")
	}
}

func TestSendOpsAlertUsesConfiguredRecipients(t *testing.T) {
	settings := &fakeSettings{active: map[string]bool{domain.TypeOpsAlert: true}}
	messages := &fakeMessages{}
	service := newTestService(settings, messages, &fakeTransport{available: true}, true)
	if err := service.SendOpsAlert(context.Background(), contracts.OpsAlert{Condition: "Prueba", Detail: "detalle"}); err != nil {
		t.Fatal(err)
	}
	if len(messages.queue) != 1 || messages.queue[0].recipient != "ops@fudia.app" {
		t.Fatalf("queue=%+v", messages.queue)
	}
	if !strings.Contains(messages.queue[0].subject, "Prueba") {
		t.Fatalf("subject=%q", messages.queue[0].subject)
	}
	// Sin destinatarios configurados: salta en silencio.
	service = NewService(settings, messages, &fakeTransport{available: true}, func() bool { return true }, nil, func() []string { return nil })
	if err := service.SendOpsAlert(context.Background(), contracts.OpsAlert{Condition: "x"}); err != nil {
		t.Fatal(err)
	}
	if len(messages.queue) != 1 {
		t.Fatalf("without recipients it must not enqueue, got %d", len(messages.queue))
	}
	if ok, reason := service.AlertsConfigured(); ok || reason != "no_recipients" {
		t.Fatalf("missing recipients must be reported: %v %q", ok, reason)
	}
	if ok, reason := newTestService(settings, messages, &fakeTransport{available: true}, false).AlertsConfigured(); ok || reason != "mailing_disabled" {
		t.Fatalf("kill-switch must be reported: %v %q", ok, reason)
	}
	if ok, _ := newTestService(settings, messages, &fakeTransport{available: true}, true).AlertsConfigured(); !ok {
		t.Fatal("configured alerts reported as unconfigured")
	}
	// La resolución usa la misma plantilla con asunto propio.
	resolved := newTestService(settings, &fakeMessages{}, &fakeTransport{available: true}, true)
	if err := resolved.SendOpsAlert(context.Background(), contracts.OpsAlert{Condition: "Prueba", Detail: "ok", Resolved: true}); err != nil {
		t.Fatal(err)
	}
	if queue := resolved.messages.(*fakeMessages).queue; len(queue) != 1 || !strings.HasPrefix(queue[0].subject, "Fudia · Resuelta: Prueba") {
		t.Fatalf("resolution subject: %+v", queue)
	}
}

func TestDispatchFencingSkipsLostLeasesAndBoundsStoredErrors(t *testing.T) {
	settings := &fakeSettings{active: map[string]bool{domain.TypeOpsAlert: true}}
	messages := &fakeMessages{
		claimed: []domain.ClaimedMessage{{ID: "lost"}, {ID: "kept"}},
		lost:    map[string]bool{"lost": true},
	}
	transport := &fakeTransport{available: true, fail: true}
	service := newTestService(settings, messages, transport, true)
	if err := service.Dispatch(context.Background()); err != nil {
		t.Fatalf("a lost lease must not abort the batch: %v", err)
	}
	if len(messages.failed) != 1 || messages.failed[0].id != "kept" || messages.failed[0].attempts != 1 {
		t.Fatalf("failed=%+v", messages.failed)
	}
	long := strings.Repeat("x", 500)
	if got := storedError(errors.New(long)); len([]rune(got)) != 300 {
		t.Fatalf("stored error must be bounded, got %d", len(got))
	}
}

func TestDispatchReleasesClaimsAfterHalfLease(t *testing.T) {
	settings := &fakeSettings{active: map[string]bool{domain.TypeOpsAlert: true}}
	messages := &fakeMessages{claimed: []domain.ClaimedMessage{{ID: "a"}, {ID: "b"}, {ID: "c"}}}
	transport := &fakeTransport{available: true}
	service := newTestService(settings, messages, transport, true)
	start := time.Unix(0, 0).UTC()
	calls := 0
	// Cada consulta del reloj avanza: tras el primer envío ya pasó media concesión.
	service.now = func() time.Time { calls++; return start.Add(time.Duration(calls-1) * defaultLease / 3) }
	if err := service.Dispatch(context.Background()); err != nil {
		t.Fatal(err)
	}
	if len(messages.delivered) != 1 || len(messages.released) != 2 {
		t.Fatalf("delivered=%v released=%v", messages.delivered, messages.released)
	}
}
