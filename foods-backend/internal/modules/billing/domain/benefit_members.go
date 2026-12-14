package domain

import (
	"errors"
	"regexp"
	"sort"
	"strings"
)

type BenefitMemberChange struct {
	Kind            string `json:"kind"`
	SubjectID       string `json:"subjectId"`
	Active          bool   `json:"active"`
	ExpectedGroupID string `json:"expectedGroupId"`
	ExpectedActive  bool   `json:"expectedActive"`
}

var benefitMemberID = regexp.MustCompile(`^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12}$`)

func NormalizeBenefitMemberChanges(groupID string, changes []BenefitMemberChange) ([]BenefitMemberChange, error) {
	invalid := errors.New("Revisa el grupo y los beneficiarios seleccionados.")
	if !benefitMemberID.MatchString(groupID) || len(changes) == 0 || len(changes) > 500 {
		return nil, invalid
	}
	out := append([]BenefitMemberChange(nil), changes...)
	seen := map[string]bool{}
	for i := range out {
		change := &out[i]
		change.SubjectID = strings.ToLower(strings.TrimSpace(change.SubjectID))
		change.ExpectedGroupID = strings.ToLower(strings.TrimSpace(change.ExpectedGroupID))
		key := change.Kind + ":" + change.SubjectID
		if (change.Kind != "staff" && change.Kind != "external") || !benefitMemberID.MatchString(change.SubjectID) || seen[key] {
			return nil, invalid
		}
		if change.ExpectedGroupID != "" && !benefitMemberID.MatchString(change.ExpectedGroupID) {
			return nil, invalid
		}
		if change.ExpectedActive && change.ExpectedGroupID == "" {
			return nil, invalid
		}
		if !change.Active && change.ExpectedGroupID != strings.ToLower(groupID) {
			return nil, invalid
		}
		seen[key] = true
	}
	sort.Slice(out, func(i, j int) bool { return out[i].Kind+out[i].SubjectID < out[j].Kind+out[j].SubjectID })
	return out, nil
}
