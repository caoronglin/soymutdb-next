package readmodel

import (
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func TestGlobalCursorRoundTripAndTamperRejection(t *testing.T) {
	secret := "unit-test-cursor-secret-0123456789"
	asmID := int64(4)
	acc := "Glyma.01G000100"
	pid := "ML-0001"
	pubID := int64(9)

	types, err := NormalizeSearchTypes(nil)
	if err != nil {
		t.Fatalf("normalize types: %v", err)
	}
	token, err := EncodeGlobalCursor(secret, "GmFT2a", types, 7, &asmID, CursorPositions{
		Gene:        &GeneCursorPos{Rank: 3, Score: 3.0, Accession: &acc, AssemblyID: &asmID, Exhausted: false},
		MutantLine:  &MutantLineCursorPos{Rank: 1, Score: 1.0, PublicID: &pid, Exhausted: true},
		Publication: &PublicationCursorPos{Rank: 1, Score: 1.0, ID: &pubID, Exhausted: true},
	})
	if err != nil {
		t.Fatalf("encode cursor: %v", err)
	}

	decoded, err := DecodeGlobalCursor(secret, token, "ｇｍｆｔ２ａ", types, 7, &asmID)
	if err != nil {
		t.Fatalf("decode NFKC/casefold equivalent query: %v", err)
	}
	if decoded.Positions.Gene == nil || *decoded.Positions.Gene.Accession != acc {
		t.Fatalf("decoded gene cursor mismatch: %+v", decoded.Positions.Gene)
	}

	// Wrong query must be rejected cleanly.
	if _, err := DecodeGlobalCursor(secret, token, "other", types, 7, &asmID); err == nil {
		t.Fatal("expected context mismatch error for different query")
	}
	// Wrong release must be rejected cleanly.
	if _, err := DecodeGlobalCursor(secret, token, "GmFT2a", types, 8, &asmID); err == nil {
		t.Fatal("expected context mismatch error for different release")
	}
	// Wrong secret / tampered signature must be rejected.
	if _, err := DecodeGlobalCursor("wrong-secret", token, "GmFT2a", types, 7, &asmID); err == nil {
		t.Fatal("expected signature error for wrong secret")
	}
	// Legacy decimal cursor remains valid.
	leg, err := DecodeGlobalCursor(secret, "40", "GmFT2a", types, 7, &asmID)
	if err != nil || !leg.IsLegacy || leg.PageOffset != 40 {
		t.Fatalf("unexpected legacy decode result: %+v err=%v", leg, err)
	}
}

func TestPythonGoCursorParity(t *testing.T) {
	apiPython := filepath.Join("..", "..", "..", "api", ".venv", "bin", "python")
	if _, err := exec.LookPath(apiPython); err != nil {
		t.Skipf("API python venv not present at %s: %v", apiPython, err)
	}

	secret := "parity-test-secret-0123456789abcdef"
	asmID := int64(3)
	acc := "Glyma.02G010000"
	pid := "ML-0042"
	pubID := int64(12)
	types, _ := NormalizeSearchTypes([]string{"gene", "mutant_line", "publication"})

	goCursor, err := EncodeGlobalCursor(secret, "GmFT2a", types, 7, &asmID, CursorPositions{
		Gene:        &GeneCursorPos{Rank: 3, Score: 3.0, Accession: &acc, AssemblyID: &asmID, Exhausted: false},
		MutantLine:  &MutantLineCursorPos{Rank: 1, Score: 1.0, PublicID: &pid, Exhausted: false},
		Publication: &PublicationCursorPos{Rank: 1, Score: 1.0, ID: &pubID, Exhausted: true},
	})
	if err != nil {
		t.Fatalf("go encode: %v", err)
	}

	script := `
import sys
sys.path.insert(0, "../api")
from app.core.site_variant import SiteVariant
from app.schemas.search import SearchResultType
from app.services.search_service import _cursor_filters, _encode_global_cursor, _decode_global_cursor

token = sys.argv[1]
decoded = _decode_global_cursor(
    token,
    query="GmFT2a",
    active_types=[SearchResultType.GENE, SearchResultType.MUTANT_LINE, SearchResultType.PUBLICATION],
    site_variant=SiteVariant.EXTERNAL,
    release_id=7,
    assembly_id=3,
)
assert decoded["positions"]["gene"]["accession"] == "Glyma.02G010000", decoded
assert decoded["positions"]["mutant_line"]["public_id"] == "ML-0042", decoded
assert decoded["positions"]["publication"]["id"] == 12, decoded

py_token = _encode_global_cursor({
    "v": 1,
    "q": _cursor_filters(
        query="GmFT2a",
        active_types=[SearchResultType.GENE, SearchResultType.MUTANT_LINE, SearchResultType.PUBLICATION],
        site_variant=SiteVariant.EXTERNAL,
        assembly_id=3,
    )["query"],
    "types": ["gene", "mutant_line", "publication"],
    "site_variant": "external",
    "release_id": 7,
    "assembly_id": 3,
    "positions": decoded["positions"],
})
print(py_token)
`
	cmd := exec.Command(apiPython, "-c", script, goCursor)
	cmd.Env = append(cmd.Environ(), "SOYMUTDB_JWT_SECRET="+secret)
	out, err := cmd.Output()
	if err != nil {
		if exitErr, ok := err.(*exec.ExitError); ok {
			t.Fatalf("python cursor parity failed: %v\nstderr:\n%s", err, string(exitErr.Stderr))
		}
		t.Fatalf("python cursor parity failed: %v", err)
	}
	pyCursor := strings.TrimSpace(string(out))
	decodedFromPy, err := DecodeGlobalCursor(secret, pyCursor, "GmFT2a", types, 7, &asmID)
	if err != nil {
		t.Fatalf("go decode python cursor failed: %v (pyCursor=%s)", err, pyCursor)
	}
	if decodedFromPy.Positions.Gene == nil || *decodedFromPy.Positions.Gene.Accession != acc {
		t.Fatalf("decoded py->go gene mismatch: %+v", decodedFromPy.Positions.Gene)
	}
}
