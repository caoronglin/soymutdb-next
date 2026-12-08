package readmodel

import (
	"context"
	"database/sql"
	"errors"
	"fmt"
	"net/url"
	"sort"
	"strconv"
	"strings"
)

var (
	// ErrNoPublishedRelease indicates there is no active published release.
	ErrNoPublishedRelease = errors.New("readmodel: no active published data release")
	// ErrReleaseNotFound indicates an explicitly requested release is missing or unpublished.
	ErrReleaseNotFound = errors.New("readmodel: release is not available")
)

const (
	searchReleaseByIDSQL = `SELECT id FROM releases WHERE id = $1 AND status = 'published' LIMIT 1`

	searchGenesSQL = `
WITH matched_pks AS (
	SELECT DISTINCT g.gene_pk
	FROM genes g
	JOIN assemblies a ON a.id = g.assembly_id
	WHERE a.release_id = $1
		AND ($2::bigint IS NULL OR g.assembly_id = $2)
		AND (
			g.accession ILIKE $3 ESCAPE '\'
			OR g.name ILIKE $3 ESCAPE '\'
			OR g.description ILIKE $3 ESCAPE '\'
		)
	UNION
	SELECT DISTINCT g.gene_pk
	FROM genes g
	JOIN assemblies a ON a.id = g.assembly_id
	JOIN gene_aliases ga ON ga.gene_id = g.gene_pk
	WHERE $4::boolean
		AND a.release_id = $1
		AND ($2::bigint IS NULL OR g.assembly_id = $2)
		AND lower(ga.alias) = lower($5)
),
ranked AS (
	SELECT
		g.gene_pk,
		g.accession,
		g.name,
		g.description,
		g.assembly_id,
		a.name AS assembly_name,
		a.version AS assembly_version,
		CASE
			WHEN $4::boolean AND lower(g.accession) = lower($5) THEN 3
			WHEN $4::boolean AND EXISTS (
				SELECT 1 FROM gene_aliases ga
				WHERE ga.gene_id = g.gene_pk AND lower(ga.alias) = lower($5)
			) THEN 2
			ELSE 1
		END AS match_rank
	FROM genes g
	JOIN assemblies a ON a.id = g.assembly_id
	JOIN matched_pks mp ON mp.gene_pk = g.gene_pk
)
SELECT
	gene_pk,
	accession,
	name,
	description,
	assembly_id,
	assembly_name,
	assembly_version,
	match_rank
FROM ranked
WHERE (
	$6::int IS NULL
	OR match_rank < $6
	OR (match_rank = $6 AND (accession > $7 OR (accession = $7 AND assembly_id > $8)))
)
ORDER BY match_rank DESC, accession ASC, assembly_id ASC
LIMIT $9 OFFSET $10`

	geneAssemblyDistSQL = `
WITH matched_pks AS (
	SELECT DISTINCT g.gene_pk
	FROM genes g
	JOIN assemblies a ON a.id = g.assembly_id
	WHERE a.release_id = $1
		AND (
			g.accession ILIKE $2 ESCAPE '\'
			OR g.name ILIKE $2 ESCAPE '\'
			OR g.description ILIKE $2 ESCAPE '\'
		)
	UNION
	SELECT DISTINCT g.gene_pk
	FROM genes g
	JOIN assemblies a ON a.id = g.assembly_id
	JOIN gene_aliases ga ON ga.gene_id = g.gene_pk
	WHERE $3::boolean
		AND a.release_id = $1
		AND lower(ga.alias) = lower($4)
)
SELECT g.assembly_id, COUNT(*)::bigint
FROM genes g
JOIN matched_pks mp ON mp.gene_pk = g.gene_pk
GROUP BY g.assembly_id`

	geneCrosswalksSQL = `
SELECT
	cw.source_gene_id,
	cw.target_gene_id,
	cw.relation_type,
	cw.provenance_source,
	sg.accession,
	sg.assembly_id,
	sa.name,
	sa.version,
	tg.accession,
	tg.assembly_id,
	ta.name,
	ta.version
FROM gene_crosswalks cw
JOIN genes sg ON sg.gene_pk = cw.source_gene_id
JOIN genes tg ON tg.gene_pk = cw.target_gene_id
JOIN assemblies sa ON sa.id = sg.assembly_id
JOIN assemblies ta ON ta.id = tg.assembly_id
JOIN releases sr ON sr.id = sa.release_id
JOIN releases tr ON tr.id = ta.release_id
WHERE (cw.source_gene_id = ANY($2) OR cw.target_gene_id = ANY($2))
	AND (cw.release_id IS NULL OR cw.release_id = $1)
	AND (sa.release_id = $1 OR sr.status = 'published')
	AND (ta.release_id = $1 OR tr.status = 'published')`

	searchMutantsExternalSQL = `
WITH ranked AS (
	SELECT
		ml.public_id,
		ml.description,
		CASE
			WHEN $3::boolean AND upper(ml.public_id) = $4 THEN 3
			ELSE 1
		END AS match_rank
	FROM mutant_lines ml
	WHERE ml.is_public IS TRUE
		AND ml.is_deleted IS FALSE
		AND ml.public_id IS NOT NULL
		AND ml.release_id = $1
		AND ml.public_id ILIKE $2 ESCAPE '\'
)
SELECT public_id, description, match_rank
FROM ranked
WHERE (
	$5::int IS NULL
	OR match_rank < $5
	OR (match_rank = $5 AND public_id > $6)
)
ORDER BY match_rank DESC, public_id ASC
LIMIT $7 OFFSET $8`

	searchPublicationsSQL = `
SELECT p.id, p.title, p.journal, 1 AS match_rank
FROM publications p
WHERE (
	p.title ILIKE $1 ESCAPE '\'
	OR p.authors ILIKE $1 ESCAPE '\'
	OR p.abstract ILIKE $1 ESCAPE '\'
)
	AND (
		$2::int IS NULL
		OR 1 < $2
		OR (1 = $2 AND p.id > $3)
	)
ORDER BY p.id ASC
LIMIT $4 OFFSET $5`

	searchSuggestSQL = `
SELECT g.accession, g.name, g.assembly_id
FROM genes g
JOIN assemblies a ON a.id = g.assembly_id
WHERE a.release_id = $1
	AND (g.accession ILIKE $2 ESCAPE '\' OR g.name ILIKE $2 ESCAPE '\')
ORDER BY g.gene_pk ASC
LIMIT $3`
)

// CrossVersionLink matches app.schemas.search.CrossVersionLink.
type CrossVersionLink struct {
	GeneAccession    string  `json:"gene_accession"`
	AssemblyID       *int64  `json:"assembly_id"`
	AssemblyName     *string `json:"assembly_name"`
	AssemblyVersion  *string `json:"assembly_version"`
	RelationType     string  `json:"relation_type"`
	ProvenanceSource string  `json:"provenance_source"`
	MatchType        string  `json:"match_type"`
}

// SearchResultItem matches app.schemas.search.SearchResultItem.
type SearchResultItem struct {
	Type         string             `json:"type"`
	ID           string             `json:"id"`
	Name         *string            `json:"name"`
	Description  *string            `json:"description"`
	Score        float64            `json:"score"`
	MatchType    string             `json:"match_type"`
	URL          *string            `json:"url"`
	Source       string             `json:"source"`
	ReleaseID    *int64             `json:"release_id"`
	AssemblyID   *int64             `json:"assembly_id"`
	Assembly     *string            `json:"assembly"`
	CrossVersion []CrossVersionLink `json:"cross_version"`
}

// GlobalSearchResponse matches app.schemas.search.GlobalSearchResponse.
type GlobalSearchResponse struct {
	Query      string             `json:"query"`
	Results    []SearchResultItem `json:"results"`
	ByType     map[string]int     `json:"by_type"`
	ByAssembly map[string]int     `json:"by_assembly"`
	Ambiguous  bool               `json:"ambiguous"`
	Cursor     *string            `json:"cursor"`
	NextCursor *string            `json:"next_cursor"`
	HasMore    bool               `json:"has_more"`
	TotalCount *int               `json:"total_count"`
}

// SearchSuggestion matches app.schemas.search.SearchSuggestion.
type SearchSuggestion struct {
	Text        string         `json:"text"`
	Type        *string        `json:"type"`
	Score       float64        `json:"score"`
	Description *string        `json:"description"`
	Metadata    map[string]any `json:"metadata"`
}

// GlobalSearchParams captures validated inputs for public global search.
type GlobalSearchParams struct {
	Query      string
	Types      []string
	Cursor     *string
	Limit      int
	AssemblyID *int64
	ReleaseID  *int64
}

type internalSearchHit struct {
	item        SearchResultItem
	genePK      *int64
	geneCursor  *GeneCursorPos
	mutCursor   *MutantLineCursorPos
	pubCursor   *PublicationCursorPos
	sourceOrder int
}

type searchStoreStmts struct {
	releaseByID   *sql.Stmt
	searchGenes   *sql.Stmt
	geneDist      *sql.Stmt
	crosswalks    *sql.Stmt
	searchMutants *sql.Stmt
	searchPubs    *sql.Stmt
	suggest       *sql.Stmt
}

func prepareSearchStmts(ctx context.Context, db Querier) (*searchStoreStmts, error) {
	var set stmtSet
	rel, err := set.prepare(ctx, db, searchReleaseByIDSQL, "search release by id")
	if err != nil {
		return nil, err
	}
	genes, err := set.prepare(ctx, db, searchGenesSQL, "search genes")
	if err != nil {
		set.closeAll()
		return nil, err
	}
	dist, err := set.prepare(ctx, db, geneAssemblyDistSQL, "search gene distribution")
	if err != nil {
		set.closeAll()
		return nil, err
	}
	cw, err := set.prepare(ctx, db, geneCrosswalksSQL, "search gene crosswalks")
	if err != nil {
		set.closeAll()
		return nil, err
	}
	muts, err := set.prepare(ctx, db, searchMutantsExternalSQL, "search mutants external")
	if err != nil {
		set.closeAll()
		return nil, err
	}
	pubs, err := set.prepare(ctx, db, searchPublicationsSQL, "search publications")
	if err != nil {
		set.closeAll()
		return nil, err
	}
	sug, err := set.prepare(ctx, db, searchSuggestSQL, "search suggest")
	if err != nil {
		set.closeAll()
		return nil, err
	}
	return &searchStoreStmts{
		releaseByID:   rel,
		searchGenes:   genes,
		geneDist:      dist,
		crosswalks:    cw,
		searchMutants: muts,
		searchPubs:    pubs,
		suggest:       sug,
	}, nil
}

func (s *searchStoreStmts) close() error {
	if s == nil {
		return nil
	}
	return errors.Join(
		s.releaseByID.Close(),
		s.searchGenes.Close(),
		s.geneDist.Close(),
		s.crosswalks.Close(),
		s.searchMutants.Close(),
		s.searchPubs.Close(),
		s.suggest.Close(),
	)
}

func escapeLike(query string) string {
	r := strings.NewReplacer(`\`, `\\`, `%`, `\%`, `_`, `\_`)
	return r.Replace(query)
}

func containsPattern(query string) string {
	return "%" + escapeLike(query) + "%"
}

func prefixPattern(query string) string {
	return escapeLike(query) + "%"
}

func isExactAccession(query string) bool {
	trimmed := strings.TrimSpace(query)
	return len(trimmed) > 0 && len(trimmed) <= 64 && !strings.ContainsRune(trimmed, ' ')
}

func normalizePublicID(value string) string {
	return strings.ToUpper(strings.TrimSpace(value))
}

func (s *Store) resolveSearchReleaseID(ctx context.Context, requested *int64) (int64, error) {
	if requested != nil {
		var id int64
		if err := s.search.releaseByID.QueryRowContext(ctx, *requested).Scan(&id); err != nil {
			if errors.Is(err, sql.ErrNoRows) {
				return 0, ErrReleaseNotFound
			}
			return 0, err
		}
		return id, nil
	}
	idPtr, err := s.PublishedReleaseID(ctx)
	if err != nil {
		return 0, err
	}
	if idPtr == nil {
		return 0, ErrNoPublishedRelease
	}
	return *idPtr, nil
}

// GlobalSearch serves public EXTERNAL global search across genes, mutant_lines, and publications.
func (s *Store) GlobalSearch(ctx context.Context, cursorSecret string, p GlobalSearchParams) (GlobalSearchResponse, error) {
	limit := p.Limit
	if limit < 1 {
		limit = 1
	} else if limit > 100 {
		limit = 100
	}
	activeTypes, err := NormalizeSearchTypes(p.Types)
	if err != nil {
		return GlobalSearchResponse{}, err
	}
	releaseID, err := s.resolveSearchReleaseID(ctx, p.ReleaseID)
	if err != nil {
		return GlobalSearchResponse{}, err
	}

	var decoded *DecodedCursor
	if p.Cursor != nil {
		d, err := DecodeGlobalCursor(cursorSecret, *p.Cursor, p.Query, activeTypes, releaseID, p.AssemblyID)
		if err != nil {
			return GlobalSearchResponse{}, err
		}
		decoded = &d
	}

	legacyCursor := decoded != nil && decoded.IsLegacy
	pageOffset := 0
	if legacyCursor {
		pageOffset = decoded.PageOffset
	}
	perType := limit / len(activeTypes)
	if perType < 1 {
		perType = 1
	}
	sourceLimit := limit + 1
	pageLimit := limit
	if legacyCursor {
		sourceLimit = perType + 1
		pageLimit = perType
	}

	pattern := containsPattern(p.Query)
	trimmed := strings.TrimSpace(p.Query)
	exact := isExactAccession(p.Query)

	var allHits []internalSearchHit
	type pageInfo struct {
		hits    []internalSearchHit
		hasMore bool
	}
	sourcePages := make(map[string]pageInfo, 3)

	if containsString(activeTypes, "gene") {
		var prev *GeneCursorPos
		exhausted := false
		if decoded != nil && !decoded.IsLegacy && decoded.Positions.Gene != nil {
			prev = decoded.Positions.Gene
			exhausted = prev.Exhausted
		}
		var hits []internalSearchHit
		if !exhausted {
			var rankArg, accArg, asmArg any
			if prev != nil && prev.Accession != nil && prev.AssemblyID != nil {
				rankArg = prev.Rank
				accArg = *prev.Accession
				asmArg = *prev.AssemblyID
			}
			var asmScope any
			if p.AssemblyID != nil {
				asmScope = *p.AssemblyID
			}
			offset := 0
			if legacyCursor {
				offset = pageOffset
			}
			rows, err := s.search.searchGenes.QueryContext(
				ctx, releaseID, asmScope, pattern, exact, trimmed,
				rankArg, accArg, asmArg, sourceLimit, offset,
			)
			if err != nil {
				return GlobalSearchResponse{}, err
			}
			for rows.Next() {
				var genePK, asmID int64
				var accession string
				var name, desc, asmName, asmVersion sql.NullString
				var rank int
				if err := rows.Scan(&genePK, &accession, &name, &desc, &asmID, &asmName, &asmVersion, &rank); err != nil {
					_ = rows.Close()
					return GlobalSearchResponse{}, err
				}
				matchType := "text"
				score := 1.0
				if rank == 3 {
					matchType = "exact"
					score = 3.0
				} else if rank == 2 {
					matchType = "alias"
					score = 2.0
				}
				title := accession
				if name.Valid && name.String != "" {
					title = name.String
				}
				var descPtr *string
				if desc.Valid {
					v := desc.String
					descPtr = &v
				}
				asmParts := make([]string, 0, 2)
				if asmName.Valid && asmName.String != "" {
					asmParts = append(asmParts, asmName.String)
				}
				if asmVersion.Valid && asmVersion.String != "" {
					asmParts = append(asmParts, asmVersion.String)
				}
				var asmLabelPtr *string
				if len(asmParts) > 0 {
					joined := strings.Join(asmParts, " ")
					asmLabelPtr = &joined
				}
				urlStr := fmt.Sprintf("/genes/%s?assembly=%d", url.PathEscape(accession), asmID)
				relCopy := releaseID
				asmCopy := asmID
				gpCopy := genePK
				accCopy := accession
				hits = append(hits, internalSearchHit{
					item: SearchResultItem{
						Type:         "gene",
						ID:           accession,
						Name:         &title,
						Description:  descPtr,
						Score:        score,
						MatchType:    matchType,
						URL:          &urlStr,
						Source:       "internal",
						ReleaseID:    &relCopy,
						AssemblyID:   &asmCopy,
						Assembly:     asmLabelPtr,
						CrossVersion: []CrossVersionLink{},
					},
					genePK: &gpCopy,
					geneCursor: &GeneCursorPos{
						Accession:  &accCopy,
						AssemblyID: &asmCopy,
						Rank:       rank,
						Score:      pyFloat(rank),
					},
				})
			}
			if err := rows.Close(); err != nil {
				return GlobalSearchResponse{}, err
			}
			if err := rows.Err(); err != nil {
				return GlobalSearchResponse{}, err
			}
		}
		srcMore := len(hits) > pageLimit
		if len(hits) > pageLimit {
			hits = hits[:pageLimit]
		}
		sourcePages["gene"] = pageInfo{hits: hits, hasMore: srcMore}
		allHits = append(allHits, hits...)
	}

	if containsString(activeTypes, "mutant_line") {
		var prev *MutantLineCursorPos
		exhausted := false
		if decoded != nil && !decoded.IsLegacy && decoded.Positions.MutantLine != nil {
			prev = decoded.Positions.MutantLine
			exhausted = prev.Exhausted
		}
		var hits []internalSearchHit
		if !exhausted {
			var rankArg, pubIDArg any
			if prev != nil && prev.PublicID != nil {
				rankArg = prev.Rank
				pubIDArg = *prev.PublicID
			}
			offset := 0
			if legacyCursor {
				offset = pageOffset
			}
			needle := ""
			if exact {
				needle = normalizePublicID(p.Query)
			}
			rows, err := s.search.searchMutants.QueryContext(
				ctx, releaseID, pattern, exact, needle, rankArg, pubIDArg, sourceLimit, offset,
			)
			if err != nil {
				return GlobalSearchResponse{}, err
			}
			for rows.Next() {
				var publicID string
				var desc sql.NullString
				var rank int
				if err := rows.Scan(&publicID, &desc, &rank); err != nil {
					_ = rows.Close()
					return GlobalSearchResponse{}, err
				}
				matchType := "text"
				score := 1.0
				if rank == 3 {
					matchType = "exact"
					score = 3.0
				}
				var descPtr *string
				if desc.Valid {
					v := desc.String
					descPtr = &v
				}
				title := publicID
				urlStr := "/mutants/" + url.PathEscape(publicID)
				relCopy := releaseID
				pidCopy := publicID
				hits = append(hits, internalSearchHit{
					item: SearchResultItem{
						Type:         "mutant_line",
						ID:           publicID,
						Name:         &title,
						Description:  descPtr,
						Score:        score,
						MatchType:    matchType,
						URL:          &urlStr,
						Source:       "internal",
						ReleaseID:    &relCopy,
						CrossVersion: []CrossVersionLink{},
					},
					mutCursor: &MutantLineCursorPos{
						PublicID: &pidCopy,
						Rank:     rank,
						Score:    pyFloat(rank),
					},
				})
			}
			if err := rows.Close(); err != nil {
				return GlobalSearchResponse{}, err
			}
			if err := rows.Err(); err != nil {
				return GlobalSearchResponse{}, err
			}
		}
		srcMore := len(hits) > pageLimit
		if len(hits) > pageLimit {
			hits = hits[:pageLimit]
		}
		sourcePages["mutant_line"] = pageInfo{hits: hits, hasMore: srcMore}
		allHits = append(allHits, hits...)
	}

	if containsString(activeTypes, "publication") {
		var prev *PublicationCursorPos
		exhausted := false
		if decoded != nil && !decoded.IsLegacy && decoded.Positions.Publication != nil {
			prev = decoded.Positions.Publication
			exhausted = prev.Exhausted
		}
		var hits []internalSearchHit
		if !exhausted {
			var rankArg, idArg any
			if prev != nil && prev.ID != nil {
				rankArg = prev.Rank
				idArg = *prev.ID
			}
			offset := 0
			if legacyCursor {
				offset = pageOffset
			}
			rows, err := s.search.searchPubs.QueryContext(
				ctx, pattern, rankArg, idArg, sourceLimit, offset,
			)
			if err != nil {
				return GlobalSearchResponse{}, err
			}
			for rows.Next() {
				var pubID int64
				var title string
				var journal sql.NullString
				var rank int
				if err := rows.Scan(&pubID, &title, &journal, &rank); err != nil {
					_ = rows.Close()
					return GlobalSearchResponse{}, err
				}
				var jPtr *string
				if journal.Valid {
					v := journal.String
					jPtr = &v
				}
				titleCopy := title
				urlStr := "/publications"
				idCopy := pubID
				hits = append(hits, internalSearchHit{
					item: SearchResultItem{
						Type:         "publication",
						ID:           strconv.FormatInt(pubID, 10),
						Name:         &titleCopy,
						Description:  jPtr,
						Score:        1.0,
						MatchType:    "text",
						URL:          &urlStr,
						Source:       "internal",
						CrossVersion: []CrossVersionLink{},
					},
					pubCursor: &PublicationCursorPos{
						ID:    &idCopy,
						Rank:  1,
						Score: 1.0,
					},
				})
			}
			if err := rows.Close(); err != nil {
				return GlobalSearchResponse{}, err
			}
			if err := rows.Err(); err != nil {
				return GlobalSearchResponse{}, err
			}
		}
		srcMore := len(hits) > pageLimit
		if len(hits) > pageLimit {
			hits = hits[:pageLimit]
		}
		sourcePages["publication"] = pageInfo{hits: hits, hasMore: srcMore}
		allHits = append(allHits, hits...)
	}

	sort.SliceStable(allHits, func(i, j int) bool {
		return allHits[i].item.Score > allHits[j].item.Score
	})
	if len(allHits) > limit {
		allHits = allHits[:limit]
	}

	visibleGenePKs := make([]int64, 0, len(allHits))
	visibleGenes := make(map[*GeneCursorPos]bool)
	visibleMutants := make(map[*MutantLineCursorPos]bool)
	visiblePubs := make(map[*PublicationCursorPos]bool)
	for i := range allHits {
		h := &allHits[i]
		if h.genePK != nil {
			visibleGenePKs = append(visibleGenePKs, *h.genePK)
		}
		if h.geneCursor != nil {
			visibleGenes[h.geneCursor] = true
		}
		if h.mutCursor != nil {
			visibleMutants[h.mutCursor] = true
		}
		if h.pubCursor != nil {
			visiblePubs[h.pubCursor] = true
		}
	}

	if len(visibleGenePKs) > 0 {
		cwMap, err := s.resolveCrossVersionLinks(ctx, visibleGenePKs, releaseID)
		if err != nil {
			return GlobalSearchResponse{}, err
		}
		for i := range allHits {
			if allHits[i].genePK != nil {
				if links, ok := cwMap[*allHits[i].genePK]; ok {
					allHits[i].item.CrossVersion = links
				}
			}
		}
	}

	positions := CursorPositions{}
	hasMore := false

	if info, ok := sourcePages["gene"]; ok {
		var vis []internalSearchHit
		for _, h := range info.hits {
			if visibleGenes[h.geneCursor] {
				vis = append(vis, h)
			}
		}
		hasMore = hasMore || info.hasMore || len(vis) < len(info.hits)
		if len(vis) > 0 {
			last := *vis[len(vis)-1].geneCursor
			last.Exhausted = !(info.hasMore || len(vis) < len(info.hits))
			positions.Gene = &last
		} else if decoded != nil && !decoded.IsLegacy && decoded.Positions.Gene != nil && decoded.Positions.Gene.Accession != nil {
			prev := *decoded.Positions.Gene
			if len(info.hits) == 0 {
				prev.Exhausted = true
			}
			positions.Gene = &prev
		} else {
			positions.Gene = &GeneCursorPos{Rank: 1, Score: 1.0, Exhausted: len(info.hits) == 0}
		}
	}

	if info, ok := sourcePages["mutant_line"]; ok {
		var vis []internalSearchHit
		for _, h := range info.hits {
			if visibleMutants[h.mutCursor] {
				vis = append(vis, h)
			}
		}
		hasMore = hasMore || info.hasMore || len(vis) < len(info.hits)
		if len(vis) > 0 {
			last := *vis[len(vis)-1].mutCursor
			last.Exhausted = !(info.hasMore || len(vis) < len(info.hits))
			positions.MutantLine = &last
		} else if decoded != nil && !decoded.IsLegacy && decoded.Positions.MutantLine != nil && decoded.Positions.MutantLine.PublicID != nil {
			prev := *decoded.Positions.MutantLine
			if len(info.hits) == 0 {
				prev.Exhausted = true
			}
			positions.MutantLine = &prev
		} else {
			positions.MutantLine = &MutantLineCursorPos{Rank: 1, Score: 1.0, Exhausted: len(info.hits) == 0}
		}
	}

	if info, ok := sourcePages["publication"]; ok {
		var vis []internalSearchHit
		for _, h := range info.hits {
			if visiblePubs[h.pubCursor] {
				vis = append(vis, h)
			}
		}
		hasMore = hasMore || info.hasMore || len(vis) < len(info.hits)
		if len(vis) > 0 {
			last := *vis[len(vis)-1].pubCursor
			last.Exhausted = !(info.hasMore || len(vis) < len(info.hits))
			positions.Publication = &last
		} else if decoded != nil && !decoded.IsLegacy && decoded.Positions.Publication != nil && decoded.Positions.Publication.ID != nil {
			prev := *decoded.Positions.Publication
			if len(info.hits) == 0 {
				prev.Exhausted = true
			}
			positions.Publication = &prev
		} else {
			positions.Publication = &PublicationCursorPos{Rank: 1, Score: 1.0, Exhausted: len(info.hits) == 0}
		}
	}

	byAssembly := make(map[string]int)
	if containsString(activeTypes, "gene") && p.AssemblyID == nil {
		rows, err := s.search.geneDist.QueryContext(ctx, releaseID, pattern, exact, trimmed)
		if err != nil {
			return GlobalSearchResponse{}, err
		}
		for rows.Next() {
			var asmID int64
			var cnt int
			if err := rows.Scan(&asmID, &cnt); err != nil {
				_ = rows.Close()
				return GlobalSearchResponse{}, err
			}
			byAssembly[strconv.FormatInt(asmID, 10)] = cnt
		}
		_ = rows.Close()
		if err := rows.Err(); err != nil {
			return GlobalSearchResponse{}, err
		}
	} else {
		for _, h := range allHits {
			if h.item.AssemblyID != nil {
				k := strconv.FormatInt(*h.item.AssemblyID, 10)
				byAssembly[k]++
			}
		}
	}

	byType := make(map[string]int, len(activeTypes))
	for _, t := range activeTypes {
		byType[t] = 0
	}
	results := make([]SearchResultItem, 0, len(allHits))
	for _, h := range allHits {
		byType[h.item.Type]++
		results = append(results, h.item)
	}

	var nextCursor *string
	if hasMore {
		if legacyCursor {
			nc := strconv.Itoa(pageOffset + perType)
			nextCursor = &nc
		} else {
			encoded, err := EncodeGlobalCursor(cursorSecret, p.Query, activeTypes, releaseID, p.AssemblyID, positions)
			if err != nil {
				return GlobalSearchResponse{}, err
			}
			nextCursor = &encoded
		}
	}

	totalCount := len(results)
	return GlobalSearchResponse{
		Query:      p.Query,
		Results:    results,
		ByType:     byType,
		ByAssembly: byAssembly,
		Ambiguous:  len(byAssembly) > 1,
		Cursor:     p.Cursor,
		NextCursor: nextCursor,
		HasMore:    hasMore,
		TotalCount: &totalCount,
	}, nil
}

func (s *Store) resolveCrossVersionLinks(ctx context.Context, genePKs []int64, releaseID int64) (map[int64][]CrossVersionLink, error) {
	matched := make(map[int64]bool, len(genePKs))
	for _, pk := range genePKs {
		matched[pk] = true
	}
	rows, err := s.search.crosswalks.QueryContext(ctx, releaseID, genePKs)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	resolved := make(map[int64][]CrossVersionLink)
	seen := make(map[int64]map[string]bool)
	for rows.Next() {
		var srcPK, tgtPK, srcAsmID, tgtAsmID int64
		var relType, provSrc, srcAcc, tgtAcc string
		var srcAsmName, srcAsmVer, tgtAsmName, tgtAsmVer sql.NullString
		if err := rows.Scan(
			&srcPK, &tgtPK, &relType, &provSrc,
			&srcAcc, &srcAsmID, &srcAsmName, &srcAsmVer,
			&tgtAcc, &tgtAsmID, &tgtAsmName, &tgtAsmVer,
		); err != nil {
			return nil, err
		}
		addLink := func(matchedPK int64, acc string, asmID int64, asmName, asmVer sql.NullString) {
			if !matched[matchedPK] {
				return
			}
			key := acc + "\x00" + relType + "\x00" + provSrc
			if seen[matchedPK] == nil {
				seen[matchedPK] = make(map[string]bool)
			}
			if seen[matchedPK][key] {
				return
			}
			seen[matchedPK][key] = true
			var namePtr, verPtr *string
			if asmName.Valid {
				v := asmName.String
				namePtr = &v
			}
			if asmVer.Valid {
				v := asmVer.String
				verPtr = &v
			}
			asmCopy := asmID
			resolved[matchedPK] = append(resolved[matchedPK], CrossVersionLink{
				GeneAccession:    acc,
				AssemblyID:       &asmCopy,
				AssemblyName:     namePtr,
				AssemblyVersion:  verPtr,
				RelationType:     relType,
				ProvenanceSource: provSrc,
				MatchType:        "cross-version",
			})
		}
		addLink(srcPK, tgtAcc, tgtAsmID, tgtAsmName, tgtAsmVer)
		addLink(tgtPK, srcAcc, srcAsmID, srcAsmName, srcAsmVer)
	}
	return resolved, rows.Err()
}

// SearchSuggest answers GET /api/v1/search/suggest scoped to a published release.
func (s *Store) SearchSuggest(ctx context.Context, query string, limit int, releaseID *int64) ([]SearchSuggestion, error) {
	if limit < 1 {
		limit = 1
	} else if limit > 20 {
		limit = 20
	}
	resolvedID, err := s.resolveSearchReleaseID(ctx, releaseID)
	if err != nil {
		if errors.Is(err, ErrNoPublishedRelease) && releaseID == nil {
			return []SearchSuggestion{}, nil
		}
		return nil, err
	}
	rows, err := s.search.suggest.QueryContext(ctx, resolvedID, prefixPattern(query), limit)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	suggestions := make([]SearchSuggestion, 0, limit)
	geneType := "gene"
	for rows.Next() {
		var accession string
		var name sql.NullString
		var asmID int64
		if err := rows.Scan(&accession, &name, &asmID); err != nil {
			return nil, err
		}
		label := accession
		if name.Valid && name.String != "" {
			label = name.String
		}
		desc := "Gene: " + label
		suggestions = append(suggestions, SearchSuggestion{
			Text:        accession,
			Type:        &geneType,
			Score:       1.0,
			Description: &desc,
			Metadata:    map[string]any{"assembly_id": asmID},
		})
	}
	return suggestions, rows.Err()
}
