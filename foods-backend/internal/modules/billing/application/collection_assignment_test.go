package application

import (
	"context"
	"errors"
	"testing"

	"github.com/foods-platform/foods-backend/internal/modules/billing/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
)

type assignedCollectionRepo struct {
	collectionRepo
	admin        bool
	currentID    string
	currentErr   error
	currentScope scope
}

func (r *assignedCollectionRepo) CanReadAllShifts(context.Context, scope) (bool, error) {
	return r.admin, nil
}
func (r *assignedCollectionRepo) CurrentShift(_ context.Context, s scope) (string, error) {
	r.currentScope = s
	if r.currentErr != nil {
		return "", r.currentErr
	}
	if r.currentID == "" {
		return "", ErrNotFound
	}
	return r.currentID, nil
}

func TestCollectionOptionsOnlyExposeTheActorsAssignedTurn(t *testing.T) {
	for _, admin := range []bool{false, true} {
		repo := &assignedCollectionRepo{admin: admin}
		repo.shift = &domain.CollectionShift{ID: "assigned-turn", CashRegisterName: "Caja del equipo", OpenedByName: "Responsable"}
		service := &Payments{repo: repo}
		access, err := service.CollectionOptions(context.Background(), scope{})
		if err != nil || access.CanChooseShift || len(access.Shifts) != 0 || access.Shift != repo.shift || access.AssignedShift != repo.shift {
			t.Fatalf("assigned operator admin=%v: %+v %v", admin, access, err)
		}
		repo.shift, repo.err = nil, ErrNotFound
		access, err = service.CollectionOptions(context.Background(), scope{})
		if err != nil || access.Shift != nil || access.AssignedShift != nil || access.CanChooseShift || len(access.Shifts) != 0 {
			t.Fatalf("unassigned operator admin=%v must not choose another box: %+v %v", admin, access, err)
		}
	}
}

func TestCollectionResolvesTheAuthenticatedAssignment(t *testing.T) {
	actor := scope{OrganizationID: "company", LocationID: "location", UserID: "operator"}
	for _, admin := range []bool{false, true} {
		repo := &assignedCollectionRepo{admin: admin, currentID: "team-turn"}
		service := &Payments{repo: repo}
		id, err := service.collectionPaymentShift(context.Background(), actor, "")
		if err != nil || id != "team-turn" || repo.currentScope != actor {
			t.Fatalf("admin=%v: turn=%q scope=%+v error=%v", admin, id, repo.currentScope, err)
		}
	}
}

func TestCollectionRejectsCrossTurnAndStaleSelections(t *testing.T) {
	for _, tc := range []struct {
		name                     string
		admin                    bool
		assigned, selected, code string
	}{
		{"administrator current ID remains compatible", true, "own", "own", ""},
		{"administrator cannot use another cashier", true, "own", "other", "cash_shift_selection_forbidden"},
		{"cashier cannot select a turn", false, "own", "own", "cash_shift_selection_forbidden"},
		{"administrator without assignment cannot collect", true, "", "", "cash_shift_required"},
		{"administrator cannot select around missing assignment", true, "", "other", "cash_shift_required"},
		{"removed collaborator cannot collect", false, "", "", "cash_shift_required"},
	} {
		t.Run(tc.name, func(t *testing.T) {
			service := &Payments{repo: &assignedCollectionRepo{admin: tc.admin, currentID: tc.assigned}}
			id, err := service.collectionPaymentShift(context.Background(), scope{}, tc.selected)
			if tc.code == "" {
				if err != nil || id != tc.assigned {
					t.Fatalf("turn=%q error=%v", id, err)
				}
				return
			}
			var failure *apperror.Error
			if !errors.As(err, &failure) || failure.Code != tc.code || id != "" {
				t.Fatalf("turn=%q error=%v", id, err)
			}
		})
	}
}

func TestCollectionAssignmentFailureDoesNotFallBack(t *testing.T) {
	repo := &assignedCollectionRepo{admin: true, currentErr: errors.New("assignment unavailable")}
	_, err := (&Payments{repo: repo}).collectionPaymentShift(context.Background(), scope{}, "")
	var failure *apperror.Error
	if !errors.As(err, &failure) || failure.Kind != apperror.Unavailable {
		t.Fatalf("unexpected error: %v", err)
	}
}
