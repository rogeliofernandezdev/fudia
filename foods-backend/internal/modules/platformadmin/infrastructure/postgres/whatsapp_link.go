package postgres

import (
	"context"
	"encoding/json"
	"github.com/foods-platform/foods-backend/internal/modules/platformadmin/domain"
)

func (r *Platform) OwnWhatsAppLink(ctx context.Context, owner string, in domain.WhatsAppConnection) (domain.WhatsAppConnection, error) {
	raw, err := json.Marshal(in)
	if err != nil {
		return in, err
	}
	var payload []byte
	err = r.db(ctx).QueryRow(ctx, `INSERT INTO platform_whatsapp_link_states(session_ref,country_code,owner_id,revision,payload)
 VALUES($1,$2,$3,$4,$5::jsonb) ON CONFLICT(session_ref) DO UPDATE SET owner_id=COALESCE(platform_whatsapp_link_states.owner_id,EXCLUDED.owner_id),
 payload=CASE WHEN EXCLUDED.revision>=platform_whatsapp_link_states.revision THEN EXCLUDED.payload ELSE platform_whatsapp_link_states.payload END,
 revision=GREATEST(EXCLUDED.revision,platform_whatsapp_link_states.revision),expires_at=now()+interval '15 minutes'
 WHERE platform_whatsapp_link_states.country_code=EXCLUDED.country_code AND (platform_whatsapp_link_states.owner_id IS NULL OR platform_whatsapp_link_states.owner_id=EXCLUDED.owner_id)
 RETURNING payload`, in.SessionRef, in.CountryCode, owner, in.Revision, string(raw)).Scan(&payload)
	if err != nil {
		return in, platformError(err)
	}
	var out domain.WhatsAppConnection
	err = json.Unmarshal(payload, &out)
	return out, err
}
func (r *Platform) WhatsAppLink(ctx context.Context, owner, ref string) (domain.WhatsAppConnection, error) {
	var raw []byte
	var out domain.WhatsAppConnection
	err := r.db(ctx).QueryRow(ctx, `SELECT payload FROM platform_whatsapp_link_states WHERE session_ref=$1 AND owner_id=$2 AND expires_at>now()`, ref, owner).Scan(&raw)
	if err != nil {
		return out, platformError(err)
	}
	err = json.Unmarshal(raw, &out)
	return out, err
}
func (r *Platform) RecordWhatsAppConnection(ctx context.Context, in domain.WhatsAppConnection) error {
	raw, err := json.Marshal(in)
	if err != nil {
		return err
	}
	_, err = r.db(ctx).Exec(ctx, `INSERT INTO platform_whatsapp_link_states(session_ref,country_code,revision,payload) VALUES($1,$2,$3,$4::jsonb)
 ON CONFLICT(session_ref) DO UPDATE SET revision=EXCLUDED.revision,payload=EXCLUDED.payload,expires_at=now()+interval '15 minutes'
 WHERE EXCLUDED.country_code=platform_whatsapp_link_states.country_code AND EXCLUDED.revision>platform_whatsapp_link_states.revision`, in.SessionRef, in.CountryCode, in.Revision, string(raw))
	return err
}
