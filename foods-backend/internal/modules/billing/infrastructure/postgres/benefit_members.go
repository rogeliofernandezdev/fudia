package postgres

import (
	"context"
	"encoding/json"

	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

// Every owner is locked in a stable order. The complete set is validated before
// either upsert; any concurrent conflict rolls the entire transaction back.
func (r *Benefits) SaveMembers(ctx context.Context, s scope, groupID string, changes []domain.BenefitMemberChange) (int, error) {
	data, err := json.Marshal(changes)
	if err != nil {
		return 0, err
	}
	var groupOK, ownersOK, relationsOK bool
	var updated int
	err = r.db(ctx).QueryRow(ctx, `
 WITH input AS MATERIALIZED (
  SELECT * FROM jsonb_to_recordset($5::jsonb) AS i(kind text,"subjectId" uuid,active boolean,"expectedGroupId" text,"expectedActive" boolean)
 ), grp AS MATERIALIZED (
  SELECT id,active FROM benefit_groups WHERE organization_id=$1 AND id=$2 FOR SHARE
 ), staff AS MATERIALIZED (
  SELECT e.id,COALESCE((SELECT (t->>'active')::boolean FROM jsonb_array_elements(e.data->'terms') t
   WHERE t->>'effectiveFrom'<=CURRENT_DATE::text ORDER BY t->>'effectiveFrom' DESC LIMIT 1),COALESCE((e.data->>'active')::boolean,true)) active
  FROM attendance_employees e WHERE e.organization_id=$1 AND e.id IN(SELECT "subjectId" FROM input WHERE kind='staff') ORDER BY e.id FOR UPDATE
 ), companies AS MATERIALIZED (
  SELECT id,active FROM third_parties WHERE organization_id=$1 AND id IN(SELECT "subjectId" FROM input WHERE kind='external') ORDER BY id FOR UPDATE
 ), owners AS MATERIALIZED (
  SELECT 'staff' kind,id,active FROM staff UNION ALL SELECT 'external',id,active FROM companies
 ), previous AS MATERIALIZED (
  SELECT m.id,m.group_id,m.active,i.kind,i."subjectId" subject_id,to_jsonb(m) data FROM benefit_memberships m JOIN input i
   ON (i.kind='staff' AND m.employee_id=i."subjectId") OR (i.kind='external' AND m.third_party_id=i."subjectId")
  WHERE m.organization_id=$1 ORDER BY m.id FOR UPDATE OF m
 ), valid AS MATERIALIZED (
  SELECT EXISTS(SELECT 1 FROM grp WHERE active OR NOT EXISTS(SELECT 1 FROM input WHERE active)) group_ok,
   (SELECT count(*) FROM owners)=(SELECT count(*) FROM input) AND NOT EXISTS(
    SELECT 1 FROM input i JOIN owners o ON o.kind=i.kind AND o.id=i."subjectId" WHERE i.active AND NOT o.active
   ) owners_ok,
   NOT EXISTS(SELECT 1 FROM input i LEFT JOIN previous p ON p.kind=i.kind AND p.subject_id=i."subjectId"
    WHERE coalesce(p.group_id::text,'')<>i."expectedGroupId" OR coalesce(p.active,false)<>i."expectedActive") relations_ok
 ), saved_staff AS (
  INSERT INTO benefit_memberships(organization_id,employee_id,group_id,active,updated_by)
  SELECT $1,i."subjectId",$2,i.active,$3 FROM input i,valid v WHERE i.kind='staff' AND v.group_ok AND v.owners_ok AND v.relations_ok
  ORDER BY i."subjectId"
  ON CONFLICT(organization_id,employee_id) DO UPDATE SET group_id=EXCLUDED.group_id,active=EXCLUDED.active,updated_by=$3,updated_at=now()
  WHERE benefit_memberships.group_id::text=(SELECT "expectedGroupId" FROM input WHERE kind='staff' AND "subjectId"=EXCLUDED.employee_id)
   AND benefit_memberships.active=(SELECT "expectedActive" FROM input WHERE kind='staff' AND "subjectId"=EXCLUDED.employee_id)
  RETURNING *
 ), saved_companies AS (
  INSERT INTO benefit_memberships(organization_id,third_party_id,group_id,active,updated_by)
  SELECT $1,i."subjectId",$2,i.active,$3 FROM input i,valid v WHERE i.kind='external' AND v.group_ok AND v.owners_ok AND v.relations_ok
  ORDER BY i."subjectId"
  ON CONFLICT(organization_id,third_party_id) DO UPDATE SET group_id=EXCLUDED.group_id,active=EXCLUDED.active,updated_by=$3,updated_at=now()
  WHERE benefit_memberships.group_id::text=(SELECT "expectedGroupId" FROM input WHERE kind='external' AND "subjectId"=EXCLUDED.third_party_id)
   AND benefit_memberships.active=(SELECT "expectedActive" FROM input WHERE kind='external' AND "subjectId"=EXCLUDED.third_party_id)
  RETURNING *
 ), saved AS MATERIALIZED (SELECT * FROM saved_staff UNION ALL SELECT * FROM saved_companies),
 events AS (
  INSERT INTO benefit_events(organization_id,location_id,entity_id,action,before_data,after_data,created_by)
  SELECT $1,$4,s.id,'member.updated',p.data,to_jsonb(s),$3 FROM saved s LEFT JOIN previous p ON p.id=s.id
 ) SELECT group_ok,owners_ok,relations_ok,(SELECT count(*) FROM saved) FROM valid`, s.OrganizationID, groupID, s.UserID, s.LocationID, string(data)).Scan(&groupOK, &ownersOK, &relationsOK, &updated)
	if err != nil {
		return 0, benefitStorage(err)
	}
	if !groupOK || !ownersOK {
		return 0, apperror.New(apperror.Conflict, "benefit_changed", "El grupo o un beneficiario cambió, está inactivo o no está disponible.")
	}
	if !relationsOK || updated != len(changes) {
		return 0, apperror.New(apperror.Conflict, "benefit_members_changed", "Las asociaciones cambiaron. Revisa la selección antes de guardar.")
	}
	return updated, nil
}
