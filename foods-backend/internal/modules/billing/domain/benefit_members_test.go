package domain

import "testing"

func TestNormalizeBenefitMemberChanges(t *testing.T) {
	group := "00000000-0000-0000-0000-000000000001"
	first := "00000000-0000-0000-0000-00000000000a"
	second := "00000000-0000-0000-0000-00000000000b"
	input := []BenefitMemberChange{{Kind: "staff", SubjectID: second, Active: true}, {Kind: "external", SubjectID: "00000000-0000-0000-0000-00000000000A", Active: false, ExpectedGroupID: group, ExpectedActive: true}}
	out, err := NormalizeBenefitMemberChanges(group, input)
	if err != nil || len(out) != 2 || out[0].SubjectID != first || out[0].Kind != "external" {
		t.Fatalf("normalization: %+v %v", out, err)
	}
	if input[0].Kind != "staff" {
		t.Fatal("normalization changed caller selection")
	}
	for _, changes := range [][]BenefitMemberChange{
		nil,
		{{Kind: "external", SubjectID: "invalid", Active: true}},
		{{Kind: "supplier", SubjectID: first, Active: true}},
		{{Kind: "external", SubjectID: first, Active: true}, {Kind: "external", SubjectID: first, Active: false, ExpectedGroupID: group}},
		{{Kind: "external", SubjectID: first, Active: true, ExpectedActive: true}},
		{{Kind: "external", SubjectID: first, Active: false, ExpectedGroupID: second, ExpectedActive: true}},
	} {
		if _, err := NormalizeBenefitMemberChanges(group, changes); err == nil {
			t.Fatalf("accepted invalid changes: %+v", changes)
		}
	}
	if _, err := NormalizeBenefitMemberChanges("invalid", input); err == nil {
		t.Fatal("accepted invalid group")
	}
	if _, err := NormalizeBenefitMemberChanges(group, make([]BenefitMemberChange, 501)); err == nil {
		t.Fatal("accepted unbounded selection")
	}
}
