package livestate

import (
	"context"
	"encoding/json"
	"errors"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"net/http"
	"net/http/httptest"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

// Authorizer is composed with Identity in cmd/api. It revalidates the hashed
// session and installs current permissions before replaying a read-only route.
type Authorizer func(context.Context, []byte, requestscope.Scope) (context.Context, error)
type Projector struct {
	Registry         *Registry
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
		SELECT p.* FROM live_read_models p WHERE p.expires_at>now() AND ($2='' OR p.id::text>$2) AND EXISTS (
		  SELECT 1 FROM jsonb_array_elements($1::jsonb) s
		  WHERE s->'payload'->>'initial'=p.id::text OR (
		    p.principal_kind <> 'partner' AND s->'payload'->>'organization'=p.organization_id::text
		    AND (s->'payload'->>'location'='' OR s->'payload'->>'location'=p.location_id::text)
		    AND (s->'payload'->>'topic'=ANY(p.topics) OR s->'payload'->>'topic'='access'))
		    OR (p.principal_kind='partner' AND s->'payload'->>'partner'=p.partner_id::text)
		    OR (s->'payload'->>'user'=p.user_id::text AND s->'payload'->>'topic'=ANY(p.topics))
		) ORDER BY p.id LIMIT 5 FOR UPDATE
	), claimed AS(
		UPDATE live_read_models p SET refresh_after=now()+make_interval(secs=>p.throttle_ms/1000.0)
		FROM matched m WHERE p.id=m.id AND m.refresh_after<=now() RETURNING p.id,p.refresh_after
	) SELECT m.id::text,m.uid,m.source,COALESCE(m.organization_id::text,''),COALESCE(m.location_id::text,''),
		COALESCE(m.user_id::text,m.principal_id::text,''),m.session_hash,m.topics,m.payload,m.status,nextval('async_signal_revision_seq'),m.principal_kind,COALESCE(m.partner_id::text,''),
		c.id IS NOT NULL,COALESCE(c.refresh_after,m.refresh_after),m.dirty_revision
	FROM matched m LEFT JOIN claimed c ON c.id=m.id ORDER BY m.id`, string(data), cursor)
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
	// Every read model uses the same authorized handler and DTO as its API.
	// No frontend price/state calculation or parallel copy of business logic.
	publish := []Model{}
	size := 0
	revoked := map[string]bool{}
	for _, m := range models {
		if revoked[m.UID] {
			continue
		}
		if !m.Ready {
			if p.Defer == nil {
				return errors.New("live throttle continuation unavailable")
			}
			if err := p.Defer(ctx, m.ID, m.RefreshAfter); err != nil {
				return err
			}
			continue
		}
		err = nil
		readCtx, cancel := context.WithTimeout(ctx, 25*time.Second)
		authorized := readCtx
		if m.Kind == "partner" {
			if p.AuthorizePartner == nil {
				cancel()
				return errors.New("partner live authorization unavailable")
			}
			authorized, err = p.AuthorizePartner(readCtx, m.SessionHash, m.Scope, m.PartnerID)
			if err == nil {
				authorized = WithReplay(authorized)
			}
		} else if m.Kind != "courier" {
			authorized, err = p.Authorize(readCtx, m.SessionHash, m.Scope)
			if err == nil {
				authorized = WithReplay(authorized)
			}
		}
		if err != nil {
			cancel()
			var failure *apperror.Error
			if !errors.As(err, &failure) || failure.Kind != apperror.Unauthenticated {
				return err
			}
			if revoke := p.Firebase.Revoke(ctx, m.UID); revoke != nil {
				return revoke
			}
			revoked[m.UID] = true
			if _, expireErr := p.Registry.DB.Exec(ctx, `UPDATE live_read_models SET expires_at=LEAST(expires_at,now()) WHERE uid=$1`, m.UID); expireErr != nil {
				return expireErr
			}
			continue
		}
		request, err := http.NewRequestWithContext(authorized, http.MethodGet, m.Source, nil)
		if err != nil {
			cancel()
			return err
		}
		request.Header.Set("Accept", "application/json")
		out := httptest.NewRecorder()
		p.Handler.ServeHTTP(out, request)
		cancel()
		if out.Code >= 500 {
			return errors.New("live read model unavailable")
		}
		if len(out.Body.Bytes()) > MaxPayloadBytes || !json.Valid(out.Body.Bytes()) {
			return errors.New("live read model exceeds document limit")
		}
		m.Payload = append([]byte{}, out.Body.Bytes()...)
		m.Status = out.Code
		if deadline := nextAttendanceChange(m.Source, m.Payload); m.Status == 200 && !deadline.IsZero() {
			if p.Defer == nil {
				return errors.New("attendance live deadline unavailable")
			}
			if err := p.Defer(ctx, m.ID, deadline); err != nil {
				return err
			}
		}
		if size+len(m.Payload) > 3*1024*1024 {
			if err := p.Firebase.Publish(ctx, publish); err != nil {
				return err
			}
			if err := p.Registry.Acknowledge(ctx, publish); err != nil {
				return err
			}
			publish = nil
			size = 0
		}
		publish = append(publish, m)
		size += len(m.Payload)
	}
	if err := p.Firebase.Publish(ctx, publish); err != nil {
		return err
	}
	if err := p.Registry.Acknowledge(ctx, publish); err != nil {
		return err
	}
	if len(models) == 5 {
		if p.Continue == nil {
			return errors.New("live pagination continuation unavailable")
		}
		return p.Continue(ctx, signals, models[len(models)-1].ID)
	}
	return nil
}
