package postgres

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/application"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/contracts"
)

func (r *Repository) SavePerson(ctx context.Context, s application.Scope, id string, in contracts.BasicPerson) (string, error) {
	var saved string
	if id == "" {
		err := r.db(ctx).QueryRow(ctx, `INSERT INTO attendance_employees(organization_id,document,user_id,data)
 SELECT $1,NULLIF($2,''),NULLIF($3,'')::uuid,jsonb_build_object('name',$4::text,'document',$2::text,'contact',$5::text,'userId',$3::text,'active',$6::boolean,'terms','[]'::jsonb)
 WHERE $3='' OR EXISTS(SELECT 1 FROM users WHERE id=NULLIF($3,'')::uuid AND organization_id=$1 AND NOT platform_admin)
 RETURNING id::text`, s.OrganizationID, in.Document, in.UserID, in.Name, in.Contact, in.Active).Scan(&saved)
		return saved, storage(err)
	}
	err := r.db(ctx).QueryRow(ctx, `UPDATE attendance_employees SET document=NULLIF($3,''),user_id=NULLIF($4,'')::uuid,
 data=data||jsonb_build_object('name',$5::text,'document',$3::text,'contact',$6::text,'userId',$4::text,'active',$7::boolean),updated_at=now()
 WHERE id=$2 AND organization_id=$1 AND ($4='' OR EXISTS(SELECT 1 FROM users WHERE id=NULLIF($4,'')::uuid AND organization_id=$1 AND NOT platform_admin)) RETURNING id::text`, s.OrganizationID, id, in.Document, in.UserID, in.Name, in.Contact, in.Active).Scan(&saved)
	return saved, storage(err)
}
