package httpapi

import (
	"bytes"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"net/url"
	"os"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"soymutdb.local/gateway/internal/apiproxy"
	"soymutdb.local/gateway/internal/genome"
	"soymutdb.local/gateway/internal/ratelimit"
	"soymutdb.local/gateway/internal/stats"
)

func newGenomeTestServer(t *testing.T, rl *ratelimit.Limiter) *Server {
	t.Helper()
	dir := t.TempDir()
	staticIndex := filepath.Join(dir, "index.html")
	if err := writeTestFile(staticIndex, "<html><body>ok</body></html>"); err != nil {
		t.Fatal(err)
	}
	srv, err := New(Config{
		Stats:        fakeSource{payload: stats.Homepage{}},
		Reads:        &fakeReadSource{},
		CursorSecret: "test-secret",
		QueryTimeout: 2 * time.Second,
		StaticDir:    dir,
		Upstream: &apiproxy.Options{
			Upstream: &url.URL{Scheme: "http", Host: "127.0.0.1:9"},
			Timeout:  time.Second,
		},
		RateLimit:    rl,
	})
	if err != nil {
		t.Fatal(err)
	}
	return srv
}

func writeTestFile(path, content string) error {
	return os.WriteFile(path, []byte(content), 0o600)
}

func TestGenomeEndpointsHappyAndErrorPaths(t *testing.T) {
	srv := newGenomeTestServer(t, nil)
	h := srv.Handler()

	// GET /api/v1/genome/ideogram
	rec := httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/genome/ideogram", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("ideogram expected 200, got %d: %s", rec.Code, rec.Body.String())
	}

	// GET /api/v1/genome/demo
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/genome/demo", nil))
	if rec.Code != http.StatusOK {
		t.Fatalf("demo expected 200, got %d", rec.Code)
	}
	var demo genome.DemoDatasetResponse
	if err := json.NewDecoder(rec.Body).Decode(&demo); err != nil {
		t.Fatalf("decode demo: %v", err)
	}
	if len(demo.Chromosomes) != 20 || len(demo.Variants) < 400 {
		t.Fatalf("unexpected demo dataset: chr=%d var=%d", len(demo.Chromosomes), len(demo.Variants))
	}

	// POST /api/v1/genome/snp-index/reanalyze
	body, err := json.Marshal(genome.ReanalyzeRequest{
		AnalysisType: genome.AnalysisMutMap,
		WindowKB:     2000,
		StepKB:       500,
		MinVariants:  1,
		Chromosomes:  demo.Chromosomes,
		Variants:     demo.Variants,
		Genes:        demo.Genes,
		Region:       &demo.DefaultView,
	})
	if err != nil {
		t.Fatal(err)
	}
	rec = httptest.NewRecorder()
	req := httptest.NewRequest(http.MethodPost, "/api/v1/genome/snp-index/reanalyze", bytes.NewReader(body))
	req.Header.Set("Content-Type", "application/json")
	h.ServeHTTP(rec, req)
	if rec.Code != http.StatusOK {
		t.Fatalf("reanalyze expected 200, got %d: %s", rec.Code, rec.Body.String())
	}
	var out genome.ReanalyzeResponse
	if err := json.NewDecoder(rec.Body).Decode(&out); err != nil {
		t.Fatalf("decode reanalyze: %v", err)
	}
	if len(out.CandidateRegions) == 0 || out.GeneTrack == nil {
		t.Fatalf("expected candidates and gene track in response")
	}

	// 405 Method Not Allowed on wrong methods
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodGet, "/api/v1/genome/snp-index/reanalyze", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405, got %d", rec.Code)
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/genome/demo", nil))
	if rec.Code != http.StatusMethodNotAllowed {
		t.Fatalf("expected 405 on POST demo, got %d", rec.Code)
	}

	// 400 on malformed JSON & invalid bounds
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/genome/snp-index/reanalyze", strings.NewReader("{bad")))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on bad JSON, got %d", rec.Code)
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/genome/snp-index/reanalyze", strings.NewReader(`{"window_kb":1}`)))
	if rec.Code != http.StatusBadRequest {
		t.Fatalf("expected 400 on invalid window_kb, got %d", rec.Code)
	}

	// 413 Request Entity Too Large (>32 MiB)
	oversize := make([]byte, genome.MaxRequestBodyBytes+1024)
	for i := range oversize {
		oversize[i] = ' '
	}
	rec = httptest.NewRecorder()
	h.ServeHTTP(rec, httptest.NewRequest(http.MethodPost, "/api/v1/genome/snp-index/reanalyze", bytes.NewReader(oversize)))
	if rec.Code != http.StatusRequestEntityTooLarge {
		t.Fatalf("expected 413 on oversized body, got %d", rec.Code)
	}
}

func TestGenomeRateLimit(t *testing.T) {
	rl, err := ratelimit.New(1, 1, 64)
	if err != nil {
		t.Fatal(err)
	}
	srv := newGenomeTestServer(t, rl)
	h := srv.Handler()

	req1 := httptest.NewRequest(http.MethodGet, "/api/v1/genome/ideogram", nil)
	req1.RemoteAddr = "203.0.113.10:1234"
	rec1 := httptest.NewRecorder()
	h.ServeHTTP(rec1, req1)
	if rec1.Code != http.StatusOK {
		t.Fatalf("first request expected 200, got %d", rec1.Code)
	}

	req2 := httptest.NewRequest(http.MethodGet, "/api/v1/genome/ideogram", nil)
	req2.RemoteAddr = "203.0.113.10:1234"
	rec2 := httptest.NewRecorder()
	h.ServeHTTP(rec2, req2)
	if rec2.Code != http.StatusTooManyRequests {
		t.Fatalf("second request expected 429, got %d", rec2.Code)
	}
}
