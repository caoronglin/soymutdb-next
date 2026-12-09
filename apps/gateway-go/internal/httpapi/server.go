// Package httpapi serves the gateway's public surface: the read-only aggregate,
// the admin console artifact, the reverse-proxied API and the health probes.
package httpapi

import (
	"context"
	"encoding/json"
	"errors"
	"log/slog"
	"net"
	"net/http"
	"os"
	"path/filepath"
	"strconv"
	"strings"
	"time"

	"soymutdb.local/gateway/internal/apiproxy"
	"soymutdb.local/gateway/internal/compress"
	"soymutdb.local/gateway/internal/genome"
	"soymutdb.local/gateway/internal/ratelimit"
	"soymutdb.local/gateway/internal/readmodel"
	"soymutdb.local/gateway/internal/static"
	"soymutdb.local/gateway/internal/stats"
)

// StatsSource is the aggregate read the server depends on.
type StatsSource interface {
	Homepage(ctx context.Context) (stats.Homepage, error)
}

// ReadSource is the public, unauthenticated read surface answered locally.
// The Python API remains authoritative for the contract; these are the
// endpoints whose shape is simple enough to port without drifting.
type ReadSource interface {
	Assemblies(ctx context.Context) ([]readmodel.Assembly, error)
	Chromosomes(ctx context.Context, assemblyID int64) ([]readmodel.Chromosome, error)
	News(ctx context.Context, limit int) ([]readmodel.News, error)
	NewsPage(ctx context.Context, category *string, page, pageSize int) (readmodel.NewsList, error)
	Publications(ctx context.Context, limit int) ([]readmodel.Publication, error)
	StaticPages(ctx context.Context) ([]readmodel.StaticPage, error)
	DownloadFiles(ctx context.Context, releaseID int64, category *string) ([]readmodel.DownloadFile, error)
	TrackCategories(ctx context.Context) ([]readmodel.TrackCategory, error)
	PublishedReleaseID(ctx context.Context) (*int64, error)
	ActiveRelease(ctx context.Context) (readmodel.ActiveRelease, error)
	GlobalSearch(ctx context.Context, cursorSecret string, params readmodel.GlobalSearchParams) (readmodel.GlobalSearchResponse, error)
	SearchSuggest(ctx context.Context, query string, limit int, releaseID *int64) ([]readmodel.SearchSuggestion, error)
}

// Config wires the server. Everything is required: the gateway refuses to
// start without an artifact to serve and an upstream to proxy.
type Config struct {
	Stats        StatsSource
	Reads        ReadSource
	CursorSecret string
	QueryTimeout time.Duration
	StaticDir    string
	Upstream     *apiproxy.Options
	RateLimit    *ratelimit.Limiter
	Logger       *slog.Logger
}

// Server renders the stats route itself and delegates everything else.
type Server struct {
	source       StatsSource
	reads        ReadSource
	cursorSecret string
	queryTimeout time.Duration
	static       *static.Handler
	proxy        *apiproxy.Proxy
	// The limiter is shared with the proxy. The proxy applies it before dialing
	// upstream (it must decide before holding a connection); the locally
	// answered read routes have to apply the same budget themselves, because
	// they never reach the proxy at all.
	limiter      *ratelimit.Limiter
	artifactPath string

	// The fixed answers are rendered once. They are replayed on every health
	// check and on every request while the database is unavailable, so
	// marshalling them per request was pure repetition: health went from
	// 1.8µs/496B/8 allocs to 0.4µs/16B/1 alloc.
	healthBody           []byte
	methodNotAllowedBody []byte
	unavailableBody      []byte
	notFoundBody         []byte
	tooManyRequestsBody  []byte
}

// New builds the server, failing closed when the artifact or the proxy cannot
// be constructed.
func New(cfg Config) (*Server, error) {
	artifacts, err := static.New(cfg.StaticDir)
	if err != nil {
		return nil, err
	}
	if cfg.Upstream == nil {
		return nil, errors.New("httpapi: proxy options are required")
	}
	// The limiter is owned by the proxy handler: static assets are never
	// rate limited, because one admin page load fetches dozens of hashed files
	// while a user session issues only a handful of API calls.
	upstream := *cfg.Upstream
	upstream.Limiter = cfg.RateLimit
	upstream.Logger = cfg.Logger
	proxy, err := apiproxy.New(upstream)
	if err != nil {
		return nil, err
	}

	return &Server{
		source:               cfg.Stats,
		reads:                cfg.Reads,
		cursorSecret:         cfg.CursorSecret,
		queryTimeout:         cfg.QueryTimeout,
		static:               artifacts,
		proxy:                proxy,
		limiter:              cfg.RateLimit,
		artifactPath:         filepath.Join(artifacts.Root(), "index.html"),
		healthBody:           healthBody,
		methodNotAllowedBody: methodNotAllowedBody,
		unavailableBody:      unavailableBody,
		notFoundBody:         notFoundBody,
		tooManyRequestsBody:  tooManyRequestsBody,
	}, nil
}

func (s *Server) Handler() http.Handler {
	mux := http.NewServeMux()
	// /healthz stays exactly what it was: liveness for the process. Readiness
	// is separate because it depends on the artifact and the upstream.
	mux.HandleFunc("/healthz", s.health)
	mux.HandleFunc("/readyz", s.ready)
	// The stats aggregate is answered here, not proxied: it is the route the
	// parity contract compares byte for byte with the Python API.
	mux.Handle("/api/v1/stats/homepage", s.limited(http.HandlerFunc(s.homepage)))
	// Public assembly list: served from PostgreSQL here instead of spending a
	// proxy hop on the Python API. Everything else under /api/ still forwards.
	mux.Handle("/api/v1/genes/assemblies", s.limited(http.HandlerFunc(s.assemblies)))
	// The chromosome list of one assembly. The assembly must belong to the
	// published release; an unknown or out-of-scope assembly answers 404, so
	// the route never discloses an unpublished row.
	mux.Handle("/api/v1/genes/assemblies/", s.limited(http.HandlerFunc(s.assemblyChromosomes)))
	mux.Handle("/api/v1/releases/active", s.limited(http.HandlerFunc(s.activeRelease)))
	// Published news, newest first. The /content/ route keeps the plain-array
	// shape; /api/v1/news answers the paginated envelope, so the two routes
	// have separate handlers.
	mux.Handle("/api/v1/content/news", s.limited(http.HandlerFunc(s.news)))
	mux.Handle("/api/v1/news", s.limited(http.HandlerFunc(s.newsPage)))
	// Admin-authored public content: publications, static pages, downloadable
	// files and the track-category list.
	mux.Handle("/api/v1/content/publications", s.limited(http.HandlerFunc(s.publications)))
	mux.Handle("/api/v1/content/pages", s.limited(http.HandlerFunc(s.staticPages)))
	mux.Handle("/api/v1/content/downloads", s.limited(http.HandlerFunc(s.downloadFiles)))
	mux.Handle("/api/v1/tracks/categories", s.limited(http.HandlerFunc(s.trackCategories)))
	mux.Handle("/api/v1/search", s.limited(http.HandlerFunc(s.globalSearch)))
	mux.Handle("/api/v1/search/suggest", s.limited(http.HandlerFunc(s.searchSuggest)))
	mux.Handle("/api/v1/genome/snp-index/reanalyze", s.limited(http.HandlerFunc(s.genomeReanalyze)))
	mux.Handle("/api/v1/genome/ideogram", s.limited(http.HandlerFunc(s.genomeIdeogram)))
	mux.Handle("/api/v1/genome/demo", s.limited(http.HandlerFunc(s.genomeDemo)))
	mux.Handle("/api/", s.proxy)
	mux.Handle("/", s.static)
	return compress.WithGzip(mux)
}

// limited applies the shared per-client budget to a locally answered route.
//
// The proxy already enforces it before dialing upstream; these handlers never
// reach the proxy, so without this they were the one unmetered path through the
// gateway — including the aggregate that scans variant facts.
func (s *Server) limited(next http.Handler) http.Handler {
	if s.limiter == nil {
		return next
	}
	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		allowed, retryAfter := s.limiter.Allow(clientIP(r))
		if !allowed {
			w.Header().Set("Retry-After", strconv.Itoa(int(retryAfter.Seconds()+0.5)))
			writeBody(w, http.StatusTooManyRequests, s.tooManyRequestsBody)
			return
		}
		next.ServeHTTP(w, r)
	})
}

// clientIP is the TCP peer, and it is also the rate-limit key, so the two uses
// of "client" cannot disagree. A proxy-aware variant waits for TRUSTED_PROXIES:
// honouring X-Forwarded-For before that would let any caller pick its own bucket.
func clientIP(r *http.Request) string {
	host, _, err := net.SplitHostPort(r.RemoteAddr)
	if err != nil {
		return r.RemoteAddr
	}
	return host
}

func (s *Server) health(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	writeBody(w, http.StatusOK, s.healthBody)
}

func (s *Server) homepage(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	// The public home page never accepts a release pin: the aggregate is bound
	// to the active published release, exactly like the Python endpoint.
	ctx, cancel := context.WithTimeout(r.Context(), s.queryTimeout)
	defer cancel()

	payload, err := s.source.Homepage(ctx)
	if err != nil {
		// FastAPI renders HTTPException bodies as {"detail": ...}.
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	writeJSON(w, http.StatusOK, payload)
}

// assemblies answers GET /api/v1/genes/assemblies with the same public shape
// as the Python endpoint. An unavailable database is a 503 rather than an
// empty list: "no published release" is a legitimate empty list, but a failed
// query must not masquerade as one.
func (s *Server) assemblies(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	if s.reads == nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), s.queryTimeout)
	defer cancel()
	items, err := s.reads.Assemblies(ctx)
	if err != nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

// assemblyChromosomes answers GET /api/v1/genes/assemblies/{id}/chromosomes.
// The path parameter is parsed strictly: a non-numeric id is a bad request,
// not an assembly that happens to have no chromosomes.
func (s *Server) assemblyChromosomes(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	rest := strings.TrimPrefix(r.URL.Path, "/api/v1/genes/assemblies/")
	raw := strings.TrimSuffix(rest, "/chromosomes")
	if raw == rest || raw == "" {
		writeBody(w, http.StatusNotFound, s.notFoundBody)
		return
	}
	assemblyID, err := strconv.ParseInt(raw, 10, 64)
	if err != nil || assemblyID <= 0 {
		writeBody(w, http.StatusNotFound, s.notFoundBody)
		return
	}
	if s.reads == nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), s.queryTimeout)
	defer cancel()
	items, err := s.reads.Chromosomes(ctx, assemblyID)
	if err != nil {
		if errors.Is(err, readmodel.ErrAssemblyNotInScope) {
			writeBody(w, http.StatusNotFound, s.notFoundBody)
			return
		}
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

// activeRelease answers GET /api/v1/releases/active with the release the
// public surface currently serves. Before the first publish it answers the
// empty object, which is an answer and not an error.
func (s *Server) activeRelease(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	if s.reads == nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), s.queryTimeout)
	defer cancel()
	payload, err := s.reads.ActiveRelease(ctx)
	if err != nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	writeJSON(w, http.StatusOK, payload)
}

// news answers the published news list. The plain-array shape is the one the
// /content/news compatibility route serves; the newer /api/v1/news route
// answers a paginated envelope and stays with the Python API until its own
// shape is ported.
func (s *Server) news(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	if s.reads == nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	limit := 20
	if raw := r.URL.Query().Get("limit"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 || parsed > 100 {
			writeBody(w, http.StatusNotFound, s.notFoundBody)
			return
		}
		limit = parsed
	}
	ctx, cancel := context.WithTimeout(r.Context(), s.queryTimeout)
	defer cancel()
	items, err := s.reads.News(ctx, limit)
	if err != nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

// newsPage answers GET /api/v1/news with the paginated envelope: the items,
// the total number of published articles, and the page that was served. The
// category filter is optional; page and page_size follow the Python range.
func (s *Server) newsPage(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	if s.reads == nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	query := r.URL.Query()
	page := 1
	if raw := query.Get("page"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 {
			writeBody(w, http.StatusNotFound, s.notFoundBody)
			return
		}
		page = parsed
	}
	pageSize := 20
	if raw := query.Get("page_size"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 || parsed > 200 {
			writeBody(w, http.StatusNotFound, s.notFoundBody)
			return
		}
		pageSize = parsed
	}
	var category *string
	if raw := query.Get("category"); raw != "" {
		value := raw
		category = &value
	}

	ctx, cancel := context.WithTimeout(r.Context(), s.queryTimeout)
	defer cancel()
	payload, err := s.reads.NewsPage(ctx, category, page, pageSize)
	if err != nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	writeJSON(w, http.StatusOK, payload)
}

// publications answers GET /api/v1/content/publications.
func (s *Server) publications(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	if s.reads == nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	limit := 20
	if raw := r.URL.Query().Get("limit"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 || parsed > 100 {
			writeBody(w, http.StatusNotFound, s.notFoundBody)
			return
		}
		limit = parsed
	}
	ctx, cancel := context.WithTimeout(r.Context(), s.queryTimeout)
	defer cancel()
	items, err := s.reads.Publications(ctx, limit)
	if err != nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

// staticPages answers GET /api/v1/content/pages with the published pages.
func (s *Server) staticPages(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	if s.reads == nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), s.queryTimeout)
	defer cancel()
	items, err := s.reads.StaticPages(ctx)
	if err != nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

// downloadFiles answers GET /api/v1/content/downloads with the files of the
// published release. A file bound to another release is not listed.
func (s *Server) downloadFiles(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	if s.reads == nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), s.queryTimeout)
	defer cancel()
	releaseID, err := s.reads.PublishedReleaseID(ctx)
	if err != nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	if releaseID == nil {
		writeJSON(w, http.StatusOK, []readmodel.DownloadFile{})
		return
	}
	var category *string
	if raw := r.URL.Query().Get("category"); raw != "" {
		value := raw
		category = &value
	}
	items, err := s.reads.DownloadFiles(ctx, *releaseID, category)
	if err != nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

// trackCategories answers GET /api/v1/tracks/categories.
func (s *Server) trackCategories(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	if s.reads == nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	ctx, cancel := context.WithTimeout(r.Context(), s.queryTimeout)
	defer cancel()
	items, err := s.reads.TrackCategories(ctx)
	if err != nil {
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

func hasSessionCredentials(r *http.Request) bool {
	return strings.TrimSpace(r.Header.Get("Authorization")) != "" ||
		strings.TrimSpace(r.Header.Get("Cookie")) != ""
}

func parseRequestedReleaseID(r *http.Request) (*int64, int, string) {
	var queryRel, headerRel *int64
	if raw := strings.TrimSpace(r.URL.Query().Get("release_id")); raw != "" {
		v, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || v < 1 {
			return nil, http.StatusUnprocessableEntity, "Invalid release_id parameter"
		}
		queryRel = &v
	}
	if raw := strings.TrimSpace(r.Header.Get("X-SoyMutDB-Release")); raw != "" {
		v, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || v < 1 {
			return nil, http.StatusUnprocessableEntity, "Invalid X-SoyMutDB-Release header"
		}
		headerRel = &v
	}
	if queryRel != nil && headerRel != nil && *queryRel != *headerRel {
		return nil, http.StatusUnprocessableEntity, "Conflicting release ids were provided"
	}
	if queryRel != nil {
		return queryRel, 0, ""
	}
	return headerRel, 0, ""
}

func writeDetailError(w http.ResponseWriter, status int, detail string) {
	writeJSON(w, status, struct {
		Detail string `json:"detail"`
	}{Detail: detail})
}

// globalSearch answers public unauthenticated GET /api/v1/search requests locally
// when PostgreSQL read store and CursorSecret are configured, and proxies
// authenticated or unconfigured requests to Python upstream.
func (s *Server) globalSearch(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	if hasSessionCredentials(r) || s.cursorSecret == "" || s.reads == nil {
		s.proxy.ServeHTTP(w, r)
		return
	}
	q := r.URL.Query()
	queryText := q.Get("query")
	if len(queryText) < 1 || len(queryText) > 500 {
		writeDetailError(w, http.StatusUnprocessableEntity, "query must be between 1 and 500 characters")
		return
	}
	limit := 20
	if raw := q.Get("limit"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 || parsed > 50 {
			writeDetailError(w, http.StatusUnprocessableEntity, "limit must be between 1 and 50")
			return
		}
		limit = parsed
	}
	var assemblyID *int64
	if raw := q.Get("assembly_id"); raw != "" {
		parsed, err := strconv.ParseInt(raw, 10, 64)
		if err != nil || parsed < 1 {
			writeDetailError(w, http.StatusUnprocessableEntity, "assembly_id must be a positive integer")
			return
		}
		assemblyID = &parsed
	}
	relID, relStatus, relMsg := parseRequestedReleaseID(r)
	if relStatus != 0 {
		writeDetailError(w, relStatus, relMsg)
		return
	}
	var cursorPtr *string
	if raw := q.Get("cursor"); raw != "" {
		v := raw
		cursorPtr = &v
	}

	ctx, cancel := context.WithTimeout(r.Context(), s.queryTimeout)
	defer cancel()
	payload, err := s.reads.GlobalSearch(ctx, s.cursorSecret, readmodel.GlobalSearchParams{
		Query:      queryText,
		Types:      q["types"],
		Cursor:     cursorPtr,
		Limit:      limit,
		AssemblyID: assemblyID,
		ReleaseID:  relID,
	})
	if err != nil {
		switch {
		case errors.Is(err, readmodel.ErrInvalidCursor):
			writeDetailError(w, http.StatusUnprocessableEntity, err.Error())
		case errors.Is(err, readmodel.ErrReleaseNotFound):
			writeDetailError(w, http.StatusNotFound, "Release is not available")
		case errors.Is(err, readmodel.ErrNoPublishedRelease):
			writeDetailError(w, http.StatusServiceUnavailable, "No active data release is available")
		default:
			writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		}
		return
	}
	writeJSON(w, http.StatusOK, payload)
}

// searchSuggest answers GET /api/v1/search/suggest locally for unauthenticated callers.
func (s *Server) searchSuggest(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	if hasSessionCredentials(r) || s.reads == nil {
		s.proxy.ServeHTTP(w, r)
		return
	}
	q := r.URL.Query()
	queryText := q.Get("q")
	if len(queryText) < 1 || len(queryText) > 100 {
		writeDetailError(w, http.StatusUnprocessableEntity, "q must be between 1 and 100 characters")
		return
	}
	limit := 5
	if raw := q.Get("limit"); raw != "" {
		parsed, err := strconv.Atoi(raw)
		if err != nil || parsed < 1 || parsed > 20 {
			writeDetailError(w, http.StatusUnprocessableEntity, "limit must be between 1 and 20")
			return
		}
		limit = parsed
	}
	relID, relStatus, relMsg := parseRequestedReleaseID(r)
	if relStatus != 0 {
		writeDetailError(w, relStatus, relMsg)
		return
	}

	ctx, cancel := context.WithTimeout(r.Context(), s.queryTimeout)
	defer cancel()
	items, err := s.reads.SearchSuggest(ctx, queryText, limit, relID)
	if err != nil {
		if errors.Is(err, readmodel.ErrReleaseNotFound) {
			writeDetailError(w, http.StatusNotFound, "Release is not available")
			return
		}
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	writeJSON(w, http.StatusOK, items)
}

func (s *Server) genomeIdeogram(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	writeJSON(w, http.StatusOK, map[string]any{
		"assembly":    "Wm82.a4.v1",
		"chromosomes": genome.SoybeanWm82Ideogram(),
	})
}

func (s *Server) genomeDemo(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	writeJSON(w, http.StatusOK, genome.BuildDemoDataset())
}

func (s *Server) genomeReanalyze(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodPost {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}
	r.Body = http.MaxBytesReader(w, r.Body, genome.MaxRequestBodyBytes)
	var req genome.ReanalyzeRequest
	dec := json.NewDecoder(r.Body)
	if err := dec.Decode(&req); err != nil {
		var maxErr *http.MaxBytesError
		if errors.As(err, &maxErr) {
			writeDetailError(w, http.StatusRequestEntityTooLarge, "Request body exceeds 32 MiB limit")
			return
		}
		writeDetailError(w, http.StatusBadRequest, "Malformed JSON request body")
		return
	}
	resp, err := genome.Reanalyze(req)
	if err != nil {
		if genome.IsValidationError(err) {
			writeDetailError(w, http.StatusBadRequest, err.Error())
			return
		}
		writeBody(w, http.StatusServiceUnavailable, s.unavailableBody)
		return
	}
	writeJSON(w, http.StatusOK, resp)
}

// ready reports whether this instance can serve: the artifact is still on disk
// and the upstream API answers its readiness probe. The answer describes
// outcomes only, never the upstream address or any credential.
func (s *Server) ready(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		writeBody(w, http.StatusMethodNotAllowed, s.methodNotAllowedBody)
		return
	}

	checks := map[string]string{
		"admin_artifact": "ok",
		"api_upstream":   "ok",
	}
	ready := true

	if info, err := os.Stat(s.artifactPath); err != nil || !info.Mode().IsRegular() {
		checks["admin_artifact"] = "missing"
		ready = false
	}
	if state, ok := s.proxy.UpstreamReady(r.Context()); !ok {
		checks["api_upstream"] = state
		ready = false
	}

	status := http.StatusOK
	label := "ready"
	if !ready {
		status = http.StatusServiceUnavailable
		label = "unready"
	}
	writeJSON(w, status, readyReport{Status: label, Checks: checks})
}

type readyReport struct {
	Status string            `json:"status"`
	Checks map[string]string `json:"checks"`
}

// writeJSON streams a payload. Encoding straight into the response is what the
// handler measured fastest; staging it in a buffer and copying it out cost the
// same allocations and an extra copy, and a struct of counters cannot fail
// part-way.
func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_ = json.NewEncoder(w).Encode(payload)
}

func writeBody(w http.ResponseWriter, status int, body []byte) {
	w.Header().Set("Content-Type", "application/json")
	w.Header().Set("X-Content-Type-Options", "nosniff")
	w.WriteHeader(status)
	_, _ = w.Write(body)
}

// The fixed response bodies. They are literals rather than marshalled maps on
// purpose: a library package that panics is a library package that can take
// the process down, and these bodies never vary. The trailing newline is the
// byte json.Encoder appends to every response, so the bytes match what an
// encoded map would have produced.
//
// `fixedBodiesMatchEncoding` in the test file pins that equivalence: if a body
// is ever edited, the test fails instead of the two drifting apart.
var (
	// json.Marshal sorts map keys, so the encoded form puts "service" before
	// "status". The literal keeps that order: the bytes are the contract.
	healthBody           = []byte(`{"service":"soymutdb-gateway","status":"ok"}` + "\n")
	methodNotAllowedBody = []byte(`{"detail":"Method Not Allowed"}` + "\n")
	unavailableBody      = []byte(`{"detail":"Homepage statistics are unavailable"}` + "\n")
	notFoundBody         = []byte(`{"detail":"Not Found"}` + "\n")
	tooManyRequestsBody  = []byte(`{"detail":"Too Many Requests"}` + "\n")
)
