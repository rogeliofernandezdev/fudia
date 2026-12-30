package livestate

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"strings"
	"time"

	"github.com/foods-platform/foods-backend/internal/platform/asyncsignals"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/jackc/pgx/v5/pgxpool"
)

const MaxPayloadBytes = 8 * 1024 * 1024

type Model struct {
	ID, UID, Source string
	Scope           requestscope.Scope
	SessionHash     []byte
	Topics          []string
	Payload         json.RawMessage
	Status          int
	Version         int64
	Kind            string
	PartnerID       string
	Ready           bool
	RefreshAfter    time.Time
	DirtyRevision   int64
}

type Registry struct{ DB *pgxpool.Pool }

// StageSignals records downstream work from the committed outbox before Tasks
// accepts its wakeup. Failed enqueues can repeat this step without changing a
// source that already observed this revision.
func (r *Registry) StageSignals(ctx context.Context, signals []asyncsignals.Signal) error {
	if len(signals) == 0 {
		return nil
	}
	data, err := json.Marshal(signals)
	if err != nil {
		return err
	}
	_, err = r.DB.Exec(ctx, `SELECT stage_live_projections($1::jsonb)`, data)
	return err
}

// Scheduler only requeues stale authorized sources; it never reads screen data.
func (r *Registry) RequeueStalled(ctx context.Context) error {
	_, err := r.DB.Exec(ctx, `SELECT repair_stalled_live_models()`)
	return err
}

// Acknowledge only after Firestore accepted the complete batch. A change that
// committed during remote I/O must retain its dirty marker for the next task.
func (r *Registry) Acknowledge(ctx context.Context, models []Model) error {
	if len(models) == 0 {
		return nil
	}
	type receipt struct {
		ID      string `json:"id"`
		Dirty   int64  `json:"dirty"`
		Version int64  `json:"version"`
	}
	receipts := make([]receipt, 0, len(models))
	for _, model := range models {
		receipts = append(receipts, receipt{model.ID, model.DirtyRevision, model.Version})
	}
	data, err := json.Marshal(receipts)
	if err != nil {
		return err
	}
	_, err = r.DB.Exec(ctx, `WITH receipts AS MATERIALIZED (
	  SELECT p.id,a.dirty,a.version FROM live_read_models p
	  JOIN jsonb_to_recordset($1::jsonb) AS a(id uuid,dirty bigint,version bigint) ON p.id=a.id
	  ORDER BY p.id FOR NO KEY UPDATE OF p
	) UPDATE live_read_models p SET
	  published_revision=GREATEST(p.published_revision,a.version),last_published_at=now(),
	  dirty_since=CASE WHEN p.dirty_revision=a.dirty THEN NULL ELSE p.dirty_since END
	  FROM receipts a WHERE p.id=a.id`, data)
	return err
}

func CourierUID(s requestscope.Scope, source string) string {
	digest := sha256.Sum256([]byte("courier:" + source + ":" + s.OrganizationID + ":" + s.LocationID))
	return hex.EncodeToString(digest[:])
}
func (r *Registry) RegisterCourier(ctx context.Context, s requestscope.Scope, source, topic string, payload []byte) (Model, error) {
	m := Model{UID: CourierUID(s, source), Scope: s, Source: source, Topics: []string{topic}, Payload: payload, Status: 200, Kind: "courier"}
	err := r.DB.QueryRow(ctx, `WITH registered AS (
	  INSERT INTO live_read_models(uid,organization_id,location_id,source,topics,payload,principal_kind)
	  VALUES($1,$2,$3,$4,$5,$6::jsonb,'courier') ON CONFLICT(uid,source) DO UPDATE
	  SET payload=EXCLUDED.payload,revision=nextval('async_signal_revision_seq'),expires_at=now()+interval '5 minutes'
	  RETURNING id,revision
	),wake AS(INSERT INTO async_signals(channel,scope,payload)
	  SELECT 'firestore','initial:'||id::text,jsonb_build_object('initial',id::text) FROM registered
	  ON CONFLICT(channel,scope) DO UPDATE SET revision=nextval('async_signal_revision_seq'),updated_at=now())
	SELECT id::text,revision FROM registered`, m.UID, s.OrganizationID, s.LocationID, source, m.Topics, string(payload)).Scan(&m.ID, &m.Version)
	return m, err
}

func (r *Registry) Register(ctx context.Context, a Admission, source string, topics []string, payload []byte) (Model, error) {
	kind, userID, principalID := a.Kind, a.Scope.UserID, ""
	if kind == "" {
		kind = "admin"
	}
	if kind == "partner" {
		principalID, userID = userID, ""
	}
	m := Model{UID: UID(a.SessionHash, a.Scope), Source: source, Scope: a.Scope, SessionHash: a.SessionHash, Topics: topics, Payload: payload, Status: 200, Kind: kind, PartnerID: a.PartnerID}
	err := r.DB.QueryRow(ctx, `WITH registered AS (
		INSERT INTO live_read_models(uid,organization_id,location_id,user_id,session_hash,source,topics,payload,throttle_ms,principal_kind,principal_id,partner_id)
		VALUES($1,NULLIF($2,'')::uuid,NULLIF($3,'')::uuid,NULLIF($4,'')::uuid,$5,$6,$7,$8::jsonb,$9,$10,NULLIF($11,'')::uuid,NULLIF($12,'')::uuid)
		ON CONFLICT(uid,source) DO UPDATE SET payload=EXCLUDED.payload,topics=EXCLUDED.topics,
		  status=200,revision=nextval('async_signal_revision_seq'),expires_at=now()+interval '5 minutes'
		RETURNING id,revision
	), wake AS (
		INSERT INTO async_signals(channel,scope,payload)
		SELECT 'firestore','initial:'||id::text,jsonb_build_object('initial',id::text) FROM registered
		ON CONFLICT(channel,scope) DO UPDATE SET revision=nextval('async_signal_revision_seq'),updated_at=now()
		) SELECT id::text,revision FROM registered`, m.UID, a.Scope.OrganizationID, a.Scope.LocationID, userID,
		a.SessionHash, source, topics, string(payload), ThrottleMilliseconds(source), kind, principalID, a.PartnerID).Scan(&m.ID, &m.Version)
	return m, err
}

// Capture registers the response that was already read, rather than reading
// the same screen a second time to seed Firestore. Authorization ran normally.
func (r *Registry) Capture(next http.Handler, onRegistered func(context.Context)) http.Handler {
	return http.HandlerFunc(func(w http.ResponseWriter, request *http.Request) {
		ctx, admission := WithAdmission(request.Context())
		request = request.WithContext(ctx)
		topics := Topics(request.URL.Path)
		pairing := request.Method == "POST" && request.URL.Path == "/v1/platform/whatsapp-channels/link"
		if (request.Method != "GET" && !pairing) || request.Header.Get("X-Fudia-Live") != "1" ||
			!(strings.HasPrefix(request.URL.Path, "/v1/admin/") || strings.HasPrefix(request.URL.Path, "/v1/platform/") || strings.HasPrefix(request.URL.Path, "/v1/delivery-partner/")) || len(topics) == 0 {
			next.ServeHTTP(w, request)
			return
		}
		out := httptest.NewRecorder()
		next.ServeHTTP(out, request.WithContext(ctx))
		for k, values := range out.Header() {
			w.Header()[k] = values
		}
		if out.Code == 200 && admission.Scope.UserID != "" && len(out.Body.Bytes()) <= MaxPayloadBytes && json.Valid(out.Body.Bytes()) {
			registerCtx, cancel := context.WithTimeout(context.WithoutCancel(ctx), 3*time.Second)
			source := request.URL.RequestURI()
			if pairing {
				source = out.Header().Get("X-Fudia-Live-Canonical-Source")
				if !strings.HasPrefix(source, "/v1/platform/whatsapp-link-sessions/") {
					cancel()
					w.WriteHeader(out.Code)
					_, _ = w.Write(out.Body.Bytes())
					return
				}
			}
			model, err := r.Register(registerCtx, *admission, source, topics, out.Body.Bytes())
			if err == nil {
				w.Header().Set("X-Fudia-Live-UID", model.UID)
				w.Header().Set("X-Fudia-Live-Source", model.ID)
				w.Header().Set("X-Fudia-Live-Version", formatVersion(model.Version))
				if onRegistered != nil {
					onRegistered(registerCtx)
				}
			}
			cancel()
		}
		w.WriteHeader(out.Code)
		_, _ = w.Write(out.Body.Bytes())
	})
}

type Renewal struct {
	Missing []string
	Queued  bool
}

// Renew extends registered sources owned by the authenticated principal. Only
// a source with a missed publication is queued again, using its canonical route.
func (r *Registry) Renew(ctx context.Context, uid string, ids []string) (Renewal, error) {
	var result Renewal
	if len(ids) == 0 || (len(ids) == 1 && ids[0] == "") {
		return result, nil
	}
	tx, err := r.DB.Begin(ctx)
	if err != nil {
		return result, err
	}
	defer tx.Rollback(ctx)
	rows, err := tx.Query(ctx, `WITH requested AS MATERIALIZED (
	  SELECT id,expires_at<=now() AND dirty_since IS NOT NULL AS missed
	  FROM live_read_models
	  WHERE uid=$1 AND id::text=ANY($2::text[]) ORDER BY id FOR NO KEY UPDATE
	), renewed AS (
	  UPDATE live_read_models p SET expires_at=now()+interval '5 minutes'
	  FROM requested r WHERE p.id=r.id RETURNING p.id,p.source,p.user_id,r.missed
	), links AS (
	  UPDATE platform_whatsapp_link_states l SET expires_at=now()+interval '15 minutes'
	  FROM renewed r WHERE l.expires_at>now() AND r.user_id=l.owner_id AND r.source='/v1/platform/whatsapp-link-sessions/'||l.session_ref
	) SELECT id::text,missed FROM renewed`, uid, ids)
	if err != nil {
		return result, err
	}
	renewed := make(map[string]bool, len(ids))
	var missed []string
	for rows.Next() {
		var id string
		var pending bool
		if err := rows.Scan(&id, &pending); err != nil {
			rows.Close()
			return result, err
		}
		renewed[id] = true
		if pending {
			missed = append(missed, id)
		}
	}
	rows.Close()
	if err := rows.Err(); err != nil {
		return result, err
	}
	for _, id := range ids {
		if id != "" && !renewed[id] {
			result.Missing = append(result.Missing, id)
		}
	}
	if len(missed) > 0 {
		if _, err := tx.Exec(ctx, `INSERT INTO async_signals(channel,scope,payload)
		  SELECT 'firestore','initial:'||id,jsonb_build_object('initial',id)
		  FROM unnest($1::text[]) id
		  ON CONFLICT(channel,scope) DO UPDATE SET revision=nextval('async_signal_revision_seq'),updated_at=now()`, missed); err != nil {
			return result, err
		}
		result.Queued = true
	}
	return result, tx.Commit(ctx)
}
