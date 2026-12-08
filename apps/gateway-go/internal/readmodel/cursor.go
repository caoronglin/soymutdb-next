package readmodel

import (
	"bytes"
	"crypto/hmac"
	"crypto/sha256"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"math"
	"sort"
	"strconv"
	"strings"

	"golang.org/x/text/cases"
	"golang.org/x/text/unicode/norm"
)

const (
	globalCursorKind    = "global-search"
	globalCursorVersion = 1
	maxCursorLength     = 8192
)

var (
	// ErrInvalidCursor indicates a malformed, tampered, or context-mismatched cursor.
	ErrInvalidCursor = errors.New("invalid global search cursor")
	allSearchTypes   = []string{"gene", "variant", "mutant_line", "phenotype", "publication"}
	cursorSources    = []string{"gene", "mutant_line", "publication"}
)

type pyFloat float64

func (f pyFloat) MarshalJSON() ([]byte, error) {
	v := float64(f)
	if math.IsNaN(v) || math.IsInf(v, 0) {
		return nil, errors.New("cursor score must be finite")
	}
	if v == math.Trunc(v) {
		return []byte(strconv.FormatFloat(v, 'f', 1, 64)), nil
	}
	return []byte(strconv.FormatFloat(v, 'g', -1, 64)), nil
}

// NormalizeSearchTypes deduplicates and orders requested entity types to match
// Python SearchResultType declaration order, defaulting to all types when empty.
func NormalizeSearchTypes(requested []string) ([]string, error) {
	if len(requested) == 0 {
		out := make([]string, len(allSearchTypes))
		copy(out, allSearchTypes)
		return out, nil
	}
	allowed := map[string]bool{
		"gene":        true,
		"variant":     true,
		"mutant_line": true,
		"phenotype":   true,
		"publication": true,
	}
	seen := make(map[string]bool, len(requested))
	for _, raw := range requested {
		item := strings.TrimSpace(raw)
		if !allowed[item] {
			return nil, fmt.Errorf("%w: invalid search result type %q", ErrInvalidCursor, item)
		}
		seen[item] = true
	}
	out := make([]string, 0, len(seen))
	for _, item := range allSearchTypes {
		if seen[item] {
			out = append(out, item)
		}
	}
	return out, nil
}

// QueryFingerprint normalizes search text identically to Python's
// NFKC + strip + casefold and hashes the UTF-8 bytes with SHA-256.
func QueryFingerprint(query string) string {
	normalized := cases.Fold().String(strings.TrimSpace(norm.NFKC.String(query)))
	sum := sha256.Sum256([]byte(normalized))
	return hex.EncodeToString(sum[:])
}

func IsLegacyDecimalCursor(cursor string) bool {
	if cursor == "" {
		return false
	}
	for i := 0; i < len(cursor); i++ {
		if cursor[i] < '0' || cursor[i] > '9' {
			return false
		}
	}
	return true
}

// CursorPositions tracks per-source keyset state inside a global search cursor.
type CursorPositions struct {
	Gene        *GeneCursorPos        `json:"gene,omitempty"`
	MutantLine  *MutantLineCursorPos  `json:"mutant_line,omitempty"`
	Publication *PublicationCursorPos `json:"publication,omitempty"`
}

// GeneCursorPos is the external keyset cursor position for gene hits.
type GeneCursorPos struct {
	Accession  *string `json:"accession"`
	AssemblyID *int64  `json:"assembly_id"`
	Exhausted  bool    `json:"exhausted"`
	Rank       int     `json:"rank"`
	Score      pyFloat `json:"score"`
}

// MutantLineCursorPos is the external keyset cursor position for mutant line hits.
type MutantLineCursorPos struct {
	Exhausted bool    `json:"exhausted"`
	PublicID  *string `json:"public_id"`
	Rank      int     `json:"rank"`
	Score     pyFloat `json:"score"`
}

// PublicationCursorPos is the keyset cursor position for publication hits.
type PublicationCursorPos struct {
	Exhausted bool    `json:"exhausted"`
	ID        *int64  `json:"id"`
	Rank      int     `json:"rank"`
	Score     pyFloat `json:"score"`
}

type cursorReleaseIdentity struct {
	Assembly   *string `json:"assembly"`
	AssemblyID *int64  `json:"assembly_id"`
	ReleaseID  int64   `json:"release_id"`
}

type cursorFilters struct {
	AssemblyID  *int64   `json:"assembly_id"`
	Query       string   `json:"query"`
	SiteVariant string   `json:"site_variant"`
	Types       []string `json:"types"`
}

type cursorDigestInput struct {
	Filters cursorFilters         `json:"filters"`
	Release cursorReleaseIdentity `json:"release"`
}

// Note: field order MUST stay strictly alphabetical for Python json.dumps(sort_keys=True) parity.
type cursorPartDigests struct {
	AssemblyID  string `json:"assembly_id"`
	Query       string `json:"query"`
	Release     string `json:"release"`
	SiteVariant string `json:"site_variant"`
	Types       string `json:"types"`
}

type cursorSortKey struct {
	Positions map[string]any `json:"positions"`
	Version   int            `json:"v"`
}

type cursorPayload struct {
	Context string            `json:"c"`
	Kind    string            `json:"k"`
	Parts   cursorPartDigests `json:"p"`
	SortKey cursorSortKey     `json:"s"`
	Version int               `json:"v"`
}

func sha256JSONHex(v any) (string, error) {
	raw, err := json.Marshal(v)
	if err != nil {
		return "", err
	}
	sum := sha256.Sum256(raw)
	return hex.EncodeToString(sum[:]), nil
}

func buildCursorBinding(query string, activeTypes []string, releaseID int64, assemblyID *int64) (string, cursorPartDigests, error) {
	if len(activeTypes) == 0 {
		activeTypes = append([]string(nil), allSearchTypes...)
	}
	qHash := QueryFingerprint(query)
	rel := cursorReleaseIdentity{
		Assembly:   nil,
		AssemblyID: assemblyID,
		ReleaseID:  releaseID,
	}
	flt := cursorFilters{
		AssemblyID:  assemblyID,
		Query:       qHash,
		SiteVariant: "external",
		Types:       activeTypes,
	}
	combined, err := sha256JSONHex(cursorDigestInput{Filters: flt, Release: rel})
	if err != nil {
		return "", cursorPartDigests{}, err
	}

	asmPart, err := sha256JSONHex(struct {
		AssemblyID *int64 `json:"assembly_id"`
	}{AssemblyID: assemblyID})
	if err != nil {
		return "", cursorPartDigests{}, err
	}
	qPart, err := sha256JSONHex(struct {
		Query string `json:"query"`
	}{Query: qHash})
	if err != nil {
		return "", cursorPartDigests{}, err
	}
	relPart, err := sha256JSONHex(struct {
		Release cursorReleaseIdentity `json:"release"`
	}{Release: rel})
	if err != nil {
		return "", cursorPartDigests{}, err
	}
	sitePart, err := sha256JSONHex(struct {
		SiteVariant string `json:"site_variant"`
	}{SiteVariant: "external"})
	if err != nil {
		return "", cursorPartDigests{}, err
	}
	typesPart, err := sha256JSONHex(struct {
		Types []string `json:"types"`
	}{Types: activeTypes})
	if err != nil {
		return "", cursorPartDigests{}, err
	}

	return combined, cursorPartDigests{
		AssemblyID:  asmPart,
		Query:       qPart,
		Release:     relPart,
		SiteVariant: sitePart,
		Types:       typesPart,
	}, nil
}

// EncodeGlobalCursor encodes and HMAC-SHA256-signs a bound external global search cursor.
func EncodeGlobalCursor(
	secret string,
	query string,
	activeTypes []string,
	releaseID int64,
	assemblyID *int64,
	positions CursorPositions,
) (string, error) {
	if secret == "" {
		return "", errors.New("readmodel: cursor secret is required")
	}
	combined, parts, err := buildCursorBinding(query, activeTypes, releaseID, assemblyID)
	if err != nil {
		return "", err
	}
	posMap := make(map[string]any, 3)
	for _, src := range cursorSources {
		if !containsString(activeTypes, src) {
			continue
		}
		switch src {
		case "gene":
			if positions.Gene != nil {
				posMap["gene"] = positions.Gene
			}
		case "mutant_line":
			if positions.MutantLine != nil {
				posMap["mutant_line"] = positions.MutantLine
			}
		case "publication":
			if positions.Publication != nil {
				posMap["publication"] = positions.Publication
			}
		}
	}
	payload := cursorPayload{
		Context: combined,
		Kind:    globalCursorKind,
		Parts:   parts,
		SortKey: cursorSortKey{
			Positions: posMap,
			Version:   globalCursorVersion,
		},
		Version: globalCursorVersion,
	}
	raw, err := json.Marshal(payload)
	if err != nil {
		return "", err
	}
	body := base64.RawURLEncoding.EncodeToString(raw)
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(body))
	sig := base64.RawURLEncoding.EncodeToString(mac.Sum(nil))
	return body + "." + sig, nil
}

// DecodedCursor represents either a legacy decimal page offset or bound keyset positions.
type DecodedCursor struct {
	IsLegacy   bool
	PageOffset int
	Positions  CursorPositions
}

// DecodeGlobalCursor verifies signature and context binding of a global search cursor.
func DecodeGlobalCursor(
	secret string,
	cursor string,
	query string,
	activeTypes []string,
	releaseID int64,
	assemblyID *int64,
) (DecodedCursor, error) {
	if cursor == "" {
		return DecodedCursor{}, fmt.Errorf("%w: empty", ErrInvalidCursor)
	}
	if IsLegacyDecimalCursor(cursor) {
		offset, err := strconv.Atoi(cursor)
		if err != nil || offset < 0 {
			return DecodedCursor{}, ErrInvalidCursor
		}
		return DecodedCursor{IsLegacy: true, PageOffset: offset}, nil
	}
	if secret == "" {
		return DecodedCursor{}, fmt.Errorf("%w: secret unconfigured", ErrInvalidCursor)
	}
	if len(cursor) > maxCursorLength {
		return DecodedCursor{}, fmt.Errorf("%w: cursor too large", ErrInvalidCursor)
	}
	dot := strings.IndexByte(cursor, '.')
	if dot <= 0 || dot >= len(cursor)-1 {
		return DecodedCursor{}, fmt.Errorf("%w: malformed separator", ErrInvalidCursor)
	}
	body := cursor[:dot]
	encSig := cursor[dot+1:]
	if strings.ContainsRune(encSig, '.') {
		return DecodedCursor{}, fmt.Errorf("%w: malformed signature", ErrInvalidCursor)
	}
	suppliedSig, err := base64.RawURLEncoding.DecodeString(encSig)
	if err != nil {
		return DecodedCursor{}, fmt.Errorf("%w: invalid signature encoding", ErrInvalidCursor)
	}
	mac := hmac.New(sha256.New, []byte(secret))
	mac.Write([]byte(body))
	expectedSig := mac.Sum(nil)
	if !hmac.Equal(expectedSig, suppliedSig) {
		return DecodedCursor{}, fmt.Errorf("%w: signature mismatch", ErrInvalidCursor)
	}
	rawPayload, err := base64.RawURLEncoding.DecodeString(body)
	if err != nil {
		return DecodedCursor{}, fmt.Errorf("%w: invalid body encoding", ErrInvalidCursor)
	}

	var envelope struct {
		Version int               `json:"v"`
		Kind    string            `json:"k"`
		Context string            `json:"c"`
		Parts   map[string]string `json:"p"`
		SortKey json.RawMessage   `json:"s"`
	}
	dec := json.NewDecoder(bytes.NewReader(rawPayload))
	dec.UseNumber()
	if err := dec.Decode(&envelope); err != nil {
		return DecodedCursor{}, fmt.Errorf("%w: invalid json", ErrInvalidCursor)
	}
	if envelope.Version != globalCursorVersion || envelope.Kind != globalCursorKind {
		return DecodedCursor{}, fmt.Errorf("%w: invalid version or kind", ErrInvalidCursor)
	}
	expectedCtx, _, err := buildCursorBinding(query, activeTypes, releaseID, assemblyID)
	if err != nil || !hmac.Equal([]byte(envelope.Context), []byte(expectedCtx)) {
		return DecodedCursor{}, fmt.Errorf("%w: context mismatch", ErrInvalidCursor)
	}

	var sortKey map[string]any
	skDec := json.NewDecoder(bytes.NewReader(envelope.SortKey))
	skDec.UseNumber()
	if err := skDec.Decode(&sortKey); err != nil || len(sortKey) != 2 {
		return DecodedCursor{}, fmt.Errorf("%w: invalid sort key", ErrInvalidCursor)
	}
	vNum, ok := sortKey["v"].(json.Number)
	if !ok {
		return DecodedCursor{}, fmt.Errorf("%w: missing inner version", ErrInvalidCursor)
	}
	if vInt, err := vNum.Int64(); err != nil || vInt != globalCursorVersion {
		return DecodedCursor{}, fmt.Errorf("%w: unknown inner version", ErrInvalidCursor)
	}
	rawPos, ok := sortKey["positions"].(map[string]any)
	if !ok {
		return DecodedCursor{}, fmt.Errorf("%w: invalid positions map", ErrInvalidCursor)
	}

	expectedSources := make([]string, 0, len(cursorSources))
	for _, src := range cursorSources {
		if containsString(activeTypes, src) {
			expectedSources = append(expectedSources, src)
		}
	}
	gotSources := make([]string, 0, len(rawPos))
	for k := range rawPos {
		gotSources = append(gotSources, k)
	}
	sort.Strings(expectedSources)
	sort.Strings(gotSources)
	if len(expectedSources) != len(gotSources) {
		return DecodedCursor{}, fmt.Errorf("%w: source set mismatch", ErrInvalidCursor)
	}
	for i := range expectedSources {
		if expectedSources[i] != gotSources[i] {
			return DecodedCursor{}, fmt.Errorf("%w: source set mismatch", ErrInvalidCursor)
		}
	}

	var out CursorPositions
	if val, has := rawPos["gene"]; has {
		pos, err := parseGeneCursorPos(val)
		if err != nil {
			return DecodedCursor{}, err
		}
		out.Gene = pos
	}
	if val, has := rawPos["mutant_line"]; has {
		pos, err := parseMutantCursorPos(val)
		if err != nil {
			return DecodedCursor{}, err
		}
		out.MutantLine = pos
	}
	if val, has := rawPos["publication"]; has {
		pos, err := parsePublicationCursorPos(val)
		if err != nil {
			return DecodedCursor{}, err
		}
		out.Publication = pos
	}
	return DecodedCursor{Positions: out}, nil
}

func parseRankScore(m map[string]any) (int, pyFloat, bool, error) {
	ex, ok := m["exhausted"].(bool)
	if !ok {
		return 0, 0, false, fmt.Errorf("%w: invalid exhausted", ErrInvalidCursor)
	}
	rankNum, ok := m["rank"].(json.Number)
	if !ok {
		return 0, 0, false, fmt.Errorf("%w: invalid rank", ErrInvalidCursor)
	}
	rank, err := rankNum.Int64()
	if err != nil || (rank != 1 && rank != 2 && rank != 3) {
		return 0, 0, false, fmt.Errorf("%w: invalid rank value", ErrInvalidCursor)
	}
	scoreNum, ok := m["score"].(json.Number)
	if !ok {
		return 0, 0, false, fmt.Errorf("%w: invalid score", ErrInvalidCursor)
	}
	score, err := scoreNum.Float64()
	if err != nil || score != float64(rank) {
		return 0, 0, false, fmt.Errorf("%w: invalid score value", ErrInvalidCursor)
	}
	return int(rank), pyFloat(score), ex, nil
}

func parseGeneCursorPos(raw any) (*GeneCursorPos, error) {
	m, ok := raw.(map[string]any)
	if !ok || len(m) != 5 {
		return nil, fmt.Errorf("%w: invalid gene position", ErrInvalidCursor)
	}
	rank, score, ex, err := parseRankScore(m)
	if err != nil {
		return nil, err
	}
	accRaw, hasAcc := m["accession"]
	asmRaw, hasAsm := m["assembly_id"]
	if !hasAcc || !hasAsm {
		return nil, fmt.Errorf("%w: missing gene keys", ErrInvalidCursor)
	}
	if accRaw == nil {
		if asmRaw != nil {
			return nil, fmt.Errorf("%w: invalid empty gene tie-breaker", ErrInvalidCursor)
		}
		return &GeneCursorPos{Exhausted: ex, Rank: rank, Score: score}, nil
	}
	acc, ok := accRaw.(string)
	if !ok || acc == "" {
		return nil, fmt.Errorf("%w: invalid gene accession", ErrInvalidCursor)
	}
	asmNum, ok := asmRaw.(json.Number)
	if !ok {
		return nil, fmt.Errorf("%w: invalid gene assembly_id", ErrInvalidCursor)
	}
	asmID, err := asmNum.Int64()
	if err != nil || asmID < 1 {
		return nil, fmt.Errorf("%w: invalid gene assembly_id range", ErrInvalidCursor)
	}
	return &GeneCursorPos{Accession: &acc, AssemblyID: &asmID, Exhausted: ex, Rank: rank, Score: score}, nil
}

func parseMutantCursorPos(raw any) (*MutantLineCursorPos, error) {
	m, ok := raw.(map[string]any)
	if !ok || len(m) != 4 {
		return nil, fmt.Errorf("%w: invalid mutant position", ErrInvalidCursor)
	}
	rank, score, ex, err := parseRankScore(m)
	if err != nil {
		return nil, err
	}
	pidRaw, has := m["public_id"]
	if !has {
		return nil, fmt.Errorf("%w: missing public_id", ErrInvalidCursor)
	}
	if pidRaw == nil {
		return &MutantLineCursorPos{Exhausted: ex, Rank: rank, Score: score}, nil
	}
	pid, ok := pidRaw.(string)
	if !ok || pid == "" {
		return nil, fmt.Errorf("%w: invalid mutant public_id", ErrInvalidCursor)
	}
	return &MutantLineCursorPos{PublicID: &pid, Exhausted: ex, Rank: rank, Score: score}, nil
}

func parsePublicationCursorPos(raw any) (*PublicationCursorPos, error) {
	m, ok := raw.(map[string]any)
	if !ok || len(m) != 4 {
		return nil, fmt.Errorf("%w: invalid publication position", ErrInvalidCursor)
	}
	rank, score, ex, err := parseRankScore(m)
	if err != nil {
		return nil, err
	}
	idRaw, has := m["id"]
	if !has {
		return nil, fmt.Errorf("%w: missing publication id", ErrInvalidCursor)
	}
	if idRaw == nil {
		return &PublicationCursorPos{Exhausted: ex, Rank: rank, Score: score}, nil
	}
	idNum, ok := idRaw.(json.Number)
	if !ok {
		return nil, fmt.Errorf("%w: invalid publication id", ErrInvalidCursor)
	}
	idVal, err := idNum.Int64()
	if err != nil || idVal < 1 {
		return nil, fmt.Errorf("%w: invalid publication id range", ErrInvalidCursor)
	}
	return &PublicationCursorPos{ID: &idVal, Exhausted: ex, Rank: rank, Score: score}, nil
}

func containsString(haystack []string, needle string) bool {
	for _, s := range haystack {
		if s == needle {
			return true
		}
	}
	return false
}
