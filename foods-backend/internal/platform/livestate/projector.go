package livestate

import (
	"context"
	"encoding/json"
	"errors"
	"net/http"
	"net/http/httptest"
	"sync"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"golang.org/x/sync/errgroup"
	"golang.org/x/sync/semaphore"
)

const projectionPageSize = 16
const parallelProjectionReads = 4

// Authorizer is composed with Identity in cmd/api. It revalidates the hashed
// session and installs current permissions before replaying a read-only route.
type Authorizer func(context.Context, []byte, requestscope.Scope) (context.Context, error)
type Projector struct {
	limitOnce        sync.Once
	readSlots        *semaphore.Weighted
	Registry         *Registry
	PendingOnly      bool
	Firebase         *Firebase
	Handler          http.Handler
	Authorize        Authorizer
	AuthorizePartner func(context.Context, []byte, requestscope.Scope, string) (context.Context, error)
	Continue         func(context.Context, []asyncsignals.Signal, string) error
	Defer            func(context.Context, string, time.Time) error
}

func (p *Projector) Publish(ctx context.Context, signals []asyncsignals.Signal) error {
	return p.PublishPage(ctx, signals, "")
}
func (p *Projector) PublishPage(ctx context.Context, signals []asyncsignals.Signal, cursor string) error {
	data, err := json.Marshal(signals)
	if err != nil {
		return err
	}
	rows, err := p.Registry.DB.Query(ctx, `WITH matched AS MATERIALIZED(
		SELECT p.* FROM live_read_models p
		WHERE p.expires_at>now() AND ($2='' OR p.id::text>$2) AND (NOT $4 OR p.dirty_since IS NOT NULL)
		AND EXISTS (
		  SELECT 1 FROM jsonb_array_elements($1::jsonb) s
		  WHERE s->'payload'->>'initial'=p.id::text OR (
		    p.principal_kind <> 'partner' AND s->'payload'->>'organization'=p.organization_id::text
		    AND (s->'payload'->>'location'='' OR s->'payload'->>'location'=p.location_id::text)
		    AND (s->'payload'->>'topic'=ANY(p.topics) OR s->'payload'->>'topic'='access'))
		    OR (p.principal_kind='partner' AND s->'payload'->>'partner'=p.partner_id::text)
		    OR (s->'payload'->>'user'=p.user_id::text AND s->'payload'->>'topic'=ANY(p.topics))
		) ORDER BY p.id LIMIT $3 FOR NO KEY UPDATE
	), claimed AS(
		UPDATE live_read_models p SET refresh_after=now()+make_interval(secs=>p.throttle_ms/1000.0)
		FROM matched m WHERE p.id=m.id AND m.refresh_after<=now() RETURNING p.id,p.refresh_after
	) SELECT m.id::text,m.uid,m.source,COALESCE(m.organization_id::text,''),COALESCE(m.location_id::text,''),
		COALESCE(m.user_id::text,m.principal_id::text,''),m.session_hash,m.topics,m.payload,m.status,nextval('async_signal_revision_seq'),m.principal_kind,COALESCE(m.partner_id::text,''),
		c.id IS NOT NULL,COALESCE(c.refresh_after,m.refresh_after),m.dirty_revision
	FROM matched m LEFT JOIN claimed c ON c.id=m.id ORDER BY m.id`, string(data), cursor, projectionPageSize, p.PendingOnly)
	if err != nil {
		return err
	}
	models := []Model{}
	for rows.Next() {
		var m Model
		if err := rows.Scan(&m.ID, &m.UID, &m.Source, &m.Scope.OrganizationID, &m.Scope.LocationID, &m.Scope.UserID, &m.SessionHash, &m.Topics, &m.Payload, &m.Status, &m.Version, &m.Kind, &m.PartnerID, &m.Ready, &m.RefreshAfter, &m.DirtyRevision); err != nil {
			rows.Close()
			return err
		}
		models = append(models, m)
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return err
	}
	// The next page doesn't have to wait for a failed read or publication.
	// The task name is stable across retries of this page.
	var continuationErr error
	if len(models) == projectionPageSize {
		if p.Continue == nil {
			continuationErr = errors.New("live pagination continuation unavailable")
		} else {
			continuationErr = p.Continue(ctx, signals, models[len(models)-1].ID)
		}
	}
	var operational, reports []Model
	for _, model := range models {
		if ThrottleMilliseconds(model.Source) >= 5000 {
			reports = append(reports, model)
		} else {
			operational = append(operational, model)
		}
	}
	// Publish actionable sources first even if a report is in the same page.
	operationalErr := p.publishModels(ctx, operational)
	return errors.Join(continuationErr, operationalErr, p.publishModels(ctx, reports))
}

func (p *Projector) publishModels(ctx context.Context, models []Model) error {
	if len(models) == 0 {
		return nil
	}
	type result struct {
		model   Model
		revoked bool
		err     error
	}
	p.limitOnce.Do(func() {
		// Reserve capacity for interactive requests even when several tasks
		// are running on one instance at the same time.
		maxConns := p.Registry.DB.Config().MaxConns
		p.readSlots = semaphore.NewWeighted(int64(max(1, min(parallelProjectionReads, maxConns/2))))
	})
	results := make([]result, len(models))
	var reads errgroup.Group
	reads.SetLimit(parallelProjectionReads)
	for i, model := range models {
		reads.Go(func() error {
			results[i].model, results[i].revoked, results[i].err = p.prepare(ctx, model)
			return nil
		})
	}
	_ = reads.Wait()

	var failures []error
	revoked := map[string]bool{}
	for _, result := range results {
		if result.err != nil {
			failures = append(failures, result.err)
		}
		uid := result.model.UID
		if !result.revoked || revoked[uid] {
			continue
		}
		revoked[uid] = true
		if err := p.Firebase.Revoke(ctx, uid); err != nil {
			failures = append(failures, err)
			continue
		}
		if _, err := p.Registry.DB.Exec(ctx, `UPDATE live_read_models SET expires_at=LEAST(expires_at,now()) WHERE uid=$1`, uid); err != nil {
			failures = append(failures, err)
		}
	}

	var batch []Model
	size := 0
	flush := func() {
		if len(batch) == 0 {
			return
		}
		if err := p.Firebase.Publish(ctx, batch); err != nil {
			failures = append(failures, err)
		} else if err := p.Registry.Acknowledge(ctx, batch); err != nil {
			failures = append(failures, err)
		}
		batch, size = nil, 0
	}
	for _, result := range results {
		m := result.model
		if result.err != nil || !m.Ready || revoked[m.UID] {
			continue
		}
		if size+len(m.Payload) > 3*1024*1024 {
			flush()
		}
		batch = append(batch, m)
		size += len(m.Payload)
	}
	flush()
	return errors.Join(failures...)
}

func (p *Projector) prepare(ctx context.Context, m Model) (Model, bool, error) {
	if !m.Ready {
		if p.Defer == nil {
			return m, false, errors.New("live throttle continuation unavailable")
		}
		return m, false, p.Defer(ctx, m.ID, m.RefreshAfter)
	}

	// Replay the canonical route with current permissions. Page selection has
	// already released its PostgreSQL connection.
	if err := p.readSlots.Acquire(ctx, 1); err != nil {
		return m, false, err
	}
	defer p.readSlots.Release(1)
	readCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
	defer cancel()
	authorized := readCtx
	var err error
	switch m.Kind {
	case "partner":
		if p.AuthorizePartner == nil {
			return m, false, errors.New("partner live authorization unavailable")
		}
		authorized, err = p.AuthorizePartner(readCtx, m.SessionHash, m.Scope, m.PartnerID)
	case "courier":
	default:
		authorized, err = p.Authorize(readCtx, m.SessionHash, m.Scope)
	}
	if err != nil {
		var failure *apperror.Error
		if errors.As(err, &failure) && failure.Kind == apperror.Unauthenticated {
			return m, true, nil
		}
		return m, false, err
	}
	if m.Kind != "courier" {
		authorized = WithReplay(authorized)
	}
	request, err := http.NewRequestWithContext(authorized, http.MethodGet, m.Source, nil)
	if err != nil {
		return m, false, err
	}
	request.Header.Set("Accept", "application/json")
	out := httptest.NewRecorder()
	p.Handler.ServeHTTP(out, request)
	if out.Code >= 500 {
		return m, false, errors.New("live read model unavailable")
	}
	if len(out.Body.Bytes()) > MaxPayloadBytes || !json.Valid(out.Body.Bytes()) {
		return m, false, errors.New("live read model exceeds document limit")
	}
	m.Payload = out.Body.Bytes()
	m.Status = out.Code
	if deadline := nextAttendanceChange(m.Source, m.Payload); m.Status == 200 && !deadline.IsZero() {
		if p.Defer == nil {
			return m, false, errors.New("attendance live deadline unavailable")
		}
		if err := p.Defer(ctx, m.ID, deadline); err != nil {
			return m, false, err
		}
	}
	return m, false, nil
}
