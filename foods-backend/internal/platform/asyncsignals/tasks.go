package asyncsignals

import (
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"net/url"
	"regexp"
	"strings"
	"time"

	"golang.org/x/oauth2/google"
)

type Tasks struct {
	Client                  *http.Client
	Queue, Target, Identity string
	Path                    string
	IncludeSignals          bool
	// PriorityTopics get their own task so alerts never wait for unrelated
	// read models or their pagination. Other signals stay coalesced.
	PriorityTopics []string
}

func NewTasks(ctx context.Context, queue, target, identity string) (*Tasks, error) {
	u, err := url.Parse(target)
	if err != nil || u.Scheme != "https" || u.Host == "" || u.User != nil || u.RawQuery != "" || u.Fragment != "" || (u.Path != "" && u.Path != "/") {
		return nil, errors.New("invalid Cloud Tasks HTTPS target")
	}
	if !regexp.MustCompile(`^projects/[a-z0-9-]+/locations/[a-z0-9-]+/queues/[a-z0-9-]+$`).MatchString(queue) ||
		!regexp.MustCompile(`^[a-z0-9-]+@[a-z0-9-]+\.iam\.gserviceaccount\.com$`).MatchString(identity) {
		return nil, errors.New("invalid Cloud Tasks configuration")
	}
	client, err := google.DefaultClient(ctx, "https://www.googleapis.com/auth/cloud-platform")
	if err != nil {
		return nil, errors.New("Cloud Tasks ADC unavailable")
	}
	client.Timeout = 10 * time.Second
	return &Tasks{Client: client, Queue: queue, Target: strings.TrimRight(target, "/"), Identity: identity}, nil
}

func (t *Tasks) Send(ctx context.Context, signals []Signal) error {
	if len(signals) == 0 {
		return nil
	}
	path := t.Path
	if path == "" {
		path = "/internal/tasks/relay"
	}
	groups := [][]Signal{}
	if t.IncludeSignals {
		var priority, regular []Signal
		for _, signal := range signals {
			var payload struct {
				Topic string `json:"topic"`
			}
			_ = json.Unmarshal(signal.Payload, &payload)
			urgent := false
			for _, topic := range t.PriorityTopics {
				if payload.Topic == topic {
					urgent = true
					break
				}
			}
			if urgent {
				priority = append(priority, signal)
			} else {
				regular = append(regular, signal)
			}
		}
		if len(priority) > 0 {
			groups = append(groups, priority)
		}
		if len(regular) > 0 {
			groups = append(groups, regular)
		}
	} else {
		for _, s := range signals {
			groups = append(groups, []Signal{s})
		}
	}
	// One wakeup drains both business outboxes in bounded batches. Its id is
	// deterministic for this signal set, including retries from other replicas.
	for _, group := range groups {
		payload := any(map[string]any{})
		if t.IncludeSignals {
			payload = map[string]any{"signals": group}
		}
		identity, _ := json.Marshal(group)
		if err := t.enqueue(ctx, path, payload, identity); err != nil {
			return err
		}
	}
	return nil
}

func (t *Tasks) Enqueue(ctx context.Context, payload any) error {
	identity, err := json.Marshal(payload)
	if err != nil {
		return err
	}
	return t.enqueue(ctx, t.Path, payload, identity)
}

func (t *Tasks) enqueue(ctx context.Context, path string, value any, identity []byte) error {
	return t.enqueueAt(ctx, path, value, identity, time.Time{})
}

// EnqueueAt retains a stable identity across retries, including after a task
// has run. Callers use a persisted PostgreSQL revision as part of the key.
func (t *Tasks) EnqueueAt(ctx context.Context, value any, key string, at time.Time) error {
	return t.enqueueAt(ctx, t.Path, value, []byte(key), at)
}
func (t *Tasks) enqueueAt(ctx context.Context, path string, value any, identity []byte, at time.Time) error {
	digest := sha256.Sum256(append([]byte(t.Target+path+":"), identity...))
	payload, err := json.Marshal(value)
	if err != nil {
		return err
	}
	task := map[string]any{
		"name": t.Queue + "/tasks/" + hex.EncodeToString(digest[:]), "dispatchDeadline": "300s",
		"httpRequest": map[string]any{"httpMethod": "POST", "url": t.Target + path,
			"headers": map[string]string{"Content-Type": "application/json"}, "body": base64.StdEncoding.EncodeToString(payload),
			"oidcToken": map[string]string{"serviceAccountEmail": t.Identity, "audience": t.Target}},
	}
	if !at.IsZero() {
		task["scheduleTime"] = at.UTC().Format(time.RFC3339Nano)
	}
	body, _ := json.Marshal(map[string]any{"task": task})
	req, err := http.NewRequestWithContext(ctx, http.MethodPost, "https://cloudtasks.googleapis.com/v2/"+t.Queue+"/tasks", bytes.NewReader(body))
	if err != nil {
		return err
	}
	req.Header.Set("Content-Type", "application/json")
	response, err := t.Client.Do(req)
	if err != nil {
		return errors.New("Cloud Tasks request failed")
	}
	_, _ = io.Copy(io.Discard, io.LimitReader(response.Body, 4096))
	response.Body.Close()
	if response.StatusCode != 200 && response.StatusCode != 409 {
		return fmt.Errorf("Cloud Tasks returned %d", response.StatusCode)
	}
	return nil
}
