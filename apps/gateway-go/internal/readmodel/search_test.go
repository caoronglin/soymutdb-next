package readmodel

import (
	"strings"
	"testing"
)

func TestSearchSQLContracts(t *testing.T) {
	// External mutant search MUST enforce visibility and public_id-only access,
	// never returning internal `id` or `name`.
	if !strings.Contains(searchMutantsExternalSQL, "ml.is_public IS TRUE") ||
		!strings.Contains(searchMutantsExternalSQL, "ml.is_deleted IS FALSE") ||
		!strings.Contains(searchMutantsExternalSQL, "ml.public_id IS NOT NULL") ||
		!strings.Contains(searchMutantsExternalSQL, "ml.release_id = $1") {
		t.Fatalf("searchMutantsExternalSQL missing required external visibility predicates")
	}
	if strings.Contains(searchMutantsExternalSQL, "ml.name") || strings.Contains(searchMutantsExternalSQL, "ml.id") {
		t.Fatalf("searchMutantsExternalSQL must never select or filter by internal id or lab name")
	}

	// Gene search MUST keep trigram/alias UNION plan and scope by release_id and optional assembly_id.
	if !strings.Contains(searchGenesSQL, "UNION") ||
		!strings.Contains(searchGenesSQL, "a.release_id = $1") ||
		!strings.Contains(searchGenesSQL, "g.assembly_id = $2") {
		t.Fatalf("searchGenesSQL missing release/assembly isolation or UNION index strategy")
	}

	// Crosswalks MUST verify both endpoint releases before disclosing links.
	if !strings.Contains(geneCrosswalksSQL, "sr.status = 'published'") ||
		!strings.Contains(geneCrosswalksSQL, "tr.status = 'published'") {
		t.Fatalf("geneCrosswalksSQL must check published status on both crosswalk endpoints")
	}
}

func TestLikeEscaping(t *testing.T) {
	got := containsPattern(`100%_a\b`)
	want := `%100\%\_a\\b%`
	if got != want {
		t.Fatalf("containsPattern = %q, want %q", got, want)
	}
	if p := prefixPattern(`Gm_%1`); p != `Gm\_\%1%` {
		t.Fatalf("prefixPattern = %q, want %q", p, `Gm\_\%1%`)
	}
}
