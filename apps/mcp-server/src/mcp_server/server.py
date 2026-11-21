"""SoyMutDB MCP server (B4): real tool implementations.

FastMCP server over **Streamable HTTP**.  Every tool is a thin passthrough
to the internal SoyMutDB REST API (apps/api) via httpx:

- base URL  : ``SOYMUTDB_API_BASE`` (default ``http://localhost:8010``)
- auth      : ``SOYMUTDB_MCP_API_TOKEN`` forwarded as ``Authorization: Bearer``
  on every internal REST call
- rate limit: global 60 req/min per MCP client (all tools) + 10
  ``blast_submit`` calls/hr per client — enforced by ``ratelimit.py``
  (Redis fixed window shared across workers, falling back to in-memory
  when Redis is unavailable); exceeds return
  ``{"error": "rate_limited", "retry_after": N}``

Write-path IDOR protection (oracle R4): ``blast_submit`` generates a random
``submitter_token`` and binds it to the job id in an in-memory ownership
registry; ``blast_job_status`` requires that token and
reject any caller that does not present the binding (``forbidden``).  The
registry is process-local — see README for the multi-process (Redis) note.

Error contract (all tools return plain dicts):

- API 404  -> ``{"error": "not_found", ...}``
- API 422  -> ``{"error": "validation", "details": [...]}``
- API 401/403 -> ``{"error": "unauthorized" | "forbidden", ...}``
- API 429  -> ``{"error": "rate_limited", "retry_after": N}``
- transport failure -> ``{"error": "upstream_unavailable", ...}``
- local limit exceeded -> ``{"error": "rate_limited", "retry_after": N}``

Run (local)::

    SOYMUTDB_API_BASE=http://localhost:8010 \\
    SOYMUTDB_MCP_API_TOKEN=... \\
    python -m mcp_server.server --host 0.0.0.0 --port 9000
"""

from __future__ import annotations

import argparse
import json
import logging
import os
import uuid
from typing import Any

import httpx
from fastmcp import Context, FastMCP
from fastmcp.server.auth import AccessToken, AuthProvider
from fastmcp.server.dependencies import get_access_token

from .manifest import MANIFEST, SERVER_NAME
from .ownership import get_ownership_store
from .ratelimit import GLOBAL_LIMITER, SUBMIT_LIMITER

# ---------------------------------------------------------------------------
# Configuration (env-driven)
# ---------------------------------------------------------------------------

API_BASE: str = os.environ.get("SOYMUTDB_API_BASE", "http://localhost:8010").rstrip("/")
#: The MCP server's own credential when it calls the API. Never handed to a
#: client: an inbound bearer that equalled this would let any caller replay it
#: straight at the API and borrow whatever scope the service identity holds.
API_TOKEN: str = os.environ.get("SOYMUTDB_MCP_API_TOKEN", "")

#: What a *client* presents to this server. Falls back to `API_TOKEN` so a
#: single-token deployment keeps working, but setting it separates the two
#: credentials: revoking MCP access then costs one value instead of rotating the
#: API service token, and the client value is useless against the API itself.
CLIENT_TOKEN: str = os.environ.get("SOYMUTDB_MCP_CLIENT_TOKEN", "")

#: What a client must present to reach a write tool. Falls back to
#: `CLIENT_TOKEN`, which is the historical single-token behaviour; set it apart
#: to make "read-only caller" a fact the server can enforce rather than a
#: promise in the docs.
WRITE_TOKEN: str = os.environ.get("SOYMUTDB_MCP_WRITE_TOKEN", "")

#: Per-request HTTP timeout (seconds).
HTTP_TIMEOUT = 30.0
logger = logging.getLogger("mcp.audit")

#: In-memory job ownership registry: ``job_id -> submitter_token``.
#: Populated by ``blast_submit``; consulted (and enforced) by the poll tools.
#: Process-local by design (B4); swap for Redis when scaling out (G3).
#: The ownership registry is shared through Redis when it is reachable; the
#: in-memory backend is only correct on a single replica (see ownership.py).
_OWNERSHIP: Any = None


async def _ownership() -> Any:
    global _OWNERSHIP
    if _OWNERSHIP is None:
        _OWNERSHIP = await get_ownership_store()
    return _OWNERSHIP


def _client_token() -> str:
    """The inbound read credential; the API token when nothing else is set."""
    return CLIENT_TOKEN or API_TOKEN


def _write_token() -> str:
    """The inbound write credential; the read credential unless set apart."""
    return WRITE_TOKEN or _client_token()


def _scopes_for(authorization: str | None) -> list[str] | None:
    """Scopes for an inbound bearer, or None when it is not a valid credential.

    A write credential may also read — BLAST submits have to be polled — but a
    read credential may never write.
    """
    if not authorization or not authorization.startswith("Bearer "):
        return None
    presented = authorization[len("Bearer ") :]
    write_token = _write_token()
    if write_token and presented == write_token:
        return ["read", "write"]
    client_token = _client_token()
    if client_token and presented == client_token:
        return ["read"]
    return None


def _authenticate_request(authorization: str | None) -> bool:
    return _scopes_for(authorization) is not None


class _McpTokenAuth(AuthProvider):
    async def verify_token(self, token: str) -> AccessToken | None:
        scopes = _scopes_for(f"Bearer {token}")
        if scopes is None:
            return None
        # `scopes` is the one place a write tool can learn that this caller may
        # write; an empty list here used to mean every authenticated caller was
        # indistinguishable.
        return AccessToken(token=token, client_id="soymutdb", scopes=scopes)


# ---------------------------------------------------------------------------
# Error types
# ---------------------------------------------------------------------------


class RateLimitedError(Exception):
    """Local rate-limit rejection (global window or blast_submit quota)."""

    def __init__(self, retry_after: int) -> None:
        super().__init__(f"rate limit exceeded, retry in {retry_after}s")
        self.retry_after = retry_after


class ApiError(Exception):
    """Non-2xx response from the internal API (envelope already parsed)."""

    def __init__(
        self,
        status_code: int,
        error_code: str,
        message: str,
        details: Any = None,
        retry_after: int | None = None,
    ) -> None:
        super().__init__(message)
        self.status_code = status_code
        self.error_code = error_code
        self.message = message
        self.details = details
        self.retry_after = retry_after


class UpstreamUnavailable(Exception):
    """Transport-level failure talking to the internal API."""

    def __init__(self, message: str) -> None:
        super().__init__(message)
        self.message = message


# ---------------------------------------------------------------------------
# Internal API plumbing
# ---------------------------------------------------------------------------


def _headers(release_id: int | None = None) -> dict[str, str]:
    """Auth headers for internal API calls (bearer token passthrough).

    ``_api_request`` always passes an explicit ``release_id``; the default is
    kept so the header dictionary stays a pure function of its inputs.
    """
    headers = {"Accept": "application/json"}
    if API_TOKEN:
        headers["Authorization"] = f"Bearer {API_TOKEN}"
    if release_id is not None:
        headers["X-SoyMutDB-Release"] = str(release_id)
    return headers


def _parse_api_error(status_code: int, body: Any, headers: Any) -> ApiError:
    """Map an API error body onto our canonical error codes."""
    code = "http_error"
    message = f"upstream HTTP {status_code}"
    details: Any = None
    if isinstance(body, dict):
        err = body.get("error")
        if isinstance(err, dict):
            code = err.get("code") or code
            message = err.get("message") or message
            details = err.get("details")
        if body.get("errors"):  # 422 field-level errors (sanitised by the API)
            details = body["errors"]

    retry_after: int | None = None
    try:
        raw = (headers or {}).get("Retry-After") or (headers or {}).get("retry-after")
        if raw is not None:
            retry_after = max(1, int(raw))
    except (TypeError, ValueError):
        retry_after = None

    if status_code == 404:
        return ApiError(404, "not_found", message, details)
    if status_code == 422:
        return ApiError(422, "validation", message, details)
    if status_code == 401:
        return ApiError(401, "unauthorized", message, details)
    if status_code == 403:
        return ApiError(403, "forbidden", message, details)
    if status_code == 429:
        return ApiError(429, "rate_limited", message, details, retry_after)
    return ApiError(status_code, "upstream_error", message, details)


async def _api_request(
    method: str,
    path: str,
    *,
    params: dict[str, Any] | None = None,
    payload: dict[str, Any] | None = None,
    release_id: int | None = None,
) -> Any:
    """Call the internal API and return the parsed JSON body.

    Raises :class:`ApiError` on HTTP >= 400 and :class:`UpstreamUnavailable`
    on transport failures.  Success responses are returned verbatim (the
    API has no success envelope — schemas are returned directly).

    ``release_id`` is forwarded as ``X-SoyMutDB-Release``.  The REST endpoints
    back ``gene_by_id`` / ``variant_by_region`` / ``stats_summary`` accept that
    header and otherwise resolve whatever release is *active* when the request
    is served — so without a pin, MCP answers are computed against a different
    release than the one the caller asked the web portal for.  The pin lives
    here, in the single transport, rather than in per-tool call sites: one
    header decision, one place to audit.
    """
    request_id = uuid.uuid4().hex
    try:
        async with httpx.AsyncClient(timeout=HTTP_TIMEOUT) as client:
            response = await client.request(
                method,
                f"{API_BASE}{path}",
                params=params,
                json=payload,
                headers=_headers(release_id),
            )
    except httpx.TimeoutException as exc:
        raise UpstreamUnavailable(f"upstream request timed out: {path}") from exc
    except httpx.TransportError as exc:
        raise UpstreamUnavailable(f"upstream unreachable: {exc}") from exc

    try:
        response_body = response.json()
    except ValueError:
        response_body = None
    upstream_request_id = (
        response.headers.get("X-Request-ID")
        or (response_body.get("request_id") if isinstance(response_body, dict) else None)
        or request_id
    )
    logger.info(json.dumps({
        "event": "mcp_upstream_request",
        "method": method,
        "path": path,
        "status": response.status_code,
        "request_id": upstream_request_id,
    }, sort_keys=True))
    if response.status_code >= 400:
        raise _parse_api_error(response.status_code, response_body, response.headers)
    return response_body if response_body is not None else {}


# ---------------------------------------------------------------------------
# Rate limiting + caller identity
# ---------------------------------------------------------------------------


def _caller_key(ctx: Context | None) -> str:
    """Per-client identity for rate limiting / quota accounting."""
    # FastMCP's client_id is metadata supplied by the client, not an
    # authentication fact. Until an authenticated principal is exposed by the
    # transport, fail closed to one shared anonymous budget.
    return "authenticated" if API_TOKEN else "anonymous"


def _enforce_rate_limit(ctx: Context | None, *, submit_quota: bool = False) -> None:
    """Global 60/min check (+ blast_submit 10/hr quota); raise on exceed."""
    key = _caller_key(ctx)
    allowed, retry_after = GLOBAL_LIMITER.check(key)
    if not allowed:
        raise RateLimitedError(retry_after)
    if submit_quota:
        allowed, retry_after = SUBMIT_LIMITER.check(key)
        if not allowed:
            raise RateLimitedError(retry_after)


def _write_scope_error() -> dict[str, Any] | None:
    """Refuse a write tool when the caller's credential cannot write.

    Only enforced when the operator separated the credentials: with the default
    single token (`WRITE_TOKEN is CLIENT_TOKEN`) every authenticated caller is a
    writer by definition, and inventing a distinction the deployment does not
    make would only break existing installations. Once
    `SOYMUTDB_MCP_WRITE_TOKEN` is set apart, the scopes assigned in
    `_McpTokenAuth.verify_token` are the fact this check reads.
    """
    if _write_token() == _client_token():
        return None
    access_token = get_access_token()
    if access_token is not None and "write" in (access_token.scopes or []):
        return None
    return {
        "error": "forbidden",
        "message": (
            "this tool needs a write credential; present "
            "SOYMUTDB_MCP_WRITE_TOKEN instead of the read token"
        ),
    }


def _rate_limit_error(
    ctx: Context | None, *, submit_quota: bool = False
) -> dict[str, Any] | None:
    """Return an error dict when rate-limited, else None (tool entry guard)."""
    try:
        _enforce_rate_limit(ctx, submit_quota=submit_quota)
    except RateLimitedError as exc:
        return _error_result(exc)
    return None


def _error_result(exc: Exception) -> dict[str, Any]:
    """Convert ApiError / UpstreamUnavailable / RateLimitedError to a dict."""
    if isinstance(exc, RateLimitedError):
        return {"error": "rate_limited", "retry_after": exc.retry_after}
    if isinstance(exc, ApiError):
        result: dict[str, Any] = {"error": exc.error_code, "message": exc.message}
        if exc.details is not None:
            result["details"] = exc.details
        if exc.retry_after is not None:
            result["retry_after"] = exc.retry_after
        return result
    if isinstance(exc, UpstreamUnavailable):
        return {"error": "upstream_unavailable", "message": exc.message}
    return {"error": "upstream_error", "message": str(exc)}


async def _safe_call(awaitable: Any) -> Any:
    """Await an API call, converting known failures into error dicts."""
    try:
        return await awaitable
    except (RateLimitedError, ApiError, UpstreamUnavailable) as exc:
        return _error_result(exc)


def _is_error(data: Any) -> bool:
    return isinstance(data, dict) and "error" in data


# ---------------------------------------------------------------------------
# IDOR protection (oracle R4): submitter-token job binding
# ---------------------------------------------------------------------------


async def _bind_job(job_id: str, submitter_token: str) -> None:
    """Bind the job to its submitter. First writer wins, so a replay cannot
    re-point an existing job at a different token."""
    await (await _ownership()).bind(job_id, submitter_token)


async def _check_ownership(
    job_id: str, submitter_token: str
) -> dict[str, Any] | None:
    """Return an error dict when the caller is not the job owner, else None.

    Fails closed: jobs with no binding (never submitted through this MCP
    server, or the registry was reset) are refused.
    """
    bound = await (await _ownership()).bound_token(job_id)
    if bound is None:
        return {
            "error": "forbidden",
            "message": "job is not bound to this MCP server (no submitter token)",
        }
    if bound != submitter_token:
        return {
            "error": "forbidden",
            "message": "job does not belong to this submitter token",
        }
    return None


# ---------------------------------------------------------------------------
# MCP server + tools
# ---------------------------------------------------------------------------

mcp = FastMCP(
    SERVER_NAME,
    instructions=(
        "SoyMutDB knowledge assistant. Read tools query the public API; "
        "write tools require the configured service token. BLAST "
        "submissions are asynchronous: blast_submit returns a "
        "submitter_token, and blast_job_status polls that job under it. "
        "job (the token is the ownership proof - keep it private)."
    ),
    version=str(MANIFEST["version"]),
    auth=_McpTokenAuth(),
)


@mcp.tool(
    name="gene_by_id",
    description="Look up a soybean gene by gene id (read-only).",
)
async def gene_by_id(
    gene_id: str,
    assembly_id: int | None = None,
    release_id: int | None = None,
    ctx: Context | None = None,
) -> dict[str, Any]:
    """GET {API_BASE}/api/v1/genes/{gene_id} → compact gene record."""
    rate_err = _rate_limit_error(ctx)
    if rate_err is not None:
        return rate_err
    params = {"assembly_id": assembly_id} if assembly_id is not None else None
    data = await _safe_call(
        _api_request(
            "GET", f"/api/v1/genes/{gene_id}", params=params, release_id=release_id
        )
    )
    if _is_error(data):
        return data
    return {
        "gene_id": data.get("gene_id") or data.get("id"),
        "assembly_id": data.get("assembly_id"),
        "chromosome": data.get("chromosome"),
        "start": data.get("start"),
        "end": data.get("end"),
        "strand": data.get("strand"),
        "name": data.get("name"),
        "biotype": data.get("biotype"),
        "description": data.get("description"),
        "variant_count": data.get("variant_count"),
        "transcript_count": len(data.get("transcripts") or []),
        "aliases": data.get("aliases") or [],
    }


@mcp.tool(
    name="variant_by_region",
    description="List variants in a genomic region (read-only).",
)
async def variant_by_region(
    assembly: str,
    chromosome: str,
    start: int,
    end: int,
    max_results: int = 1000,
    release_id: int | None = None,
    ctx: Context | None = None,
) -> dict[str, Any]:
    """GET {API_BASE}/api/v1/variants/region → {count, variants}."""
    rate_err = _rate_limit_error(ctx)
    if rate_err is not None:
        return rate_err
    # The API caps max_results at 10_000; clamp here so callers never 422.
    max_results = max(1, min(int(max_results), 10_000))
    data = await _safe_call(
        _api_request(
            "GET",
            "/api/v1/variants/region",
            params={
                "assembly": assembly,
                "chromosome": chromosome,
                "start": start,
                "end": end,
                "max_results": max_results,
            },
            release_id=release_id,
        )
    )
    if _is_error(data):
        return data
    variants = [
        {
            "variant_id": v.get("variant_id") or v.get("id"),
            "chromosome": v.get("chromosome"),
            "position": v.get("position"),
            "ref_allele": v.get("ref_allele"),
            "alt_allele": v.get("alt_allele"),
            "variant_type": v.get("variant_type"),
            "quality": v.get("quality"),
            "filter_status": v.get("filter_status"),
            "allele_frequency": v.get("allele_frequency"),
        }
        for v in data
        if isinstance(v, dict)
    ]
    return {"count": len(variants), "variants": variants}


@mcp.tool(
    name="news_list",
    description="List published news articles, optionally by category (read-only).",
)
async def news_list(
    category: str | None = None,
    page: int = 1,
    page_size: int = 20,
    ctx: Context | None = None,
) -> dict[str, Any]:
    """GET {API_BASE}/api/v1/news → paginated list."""
    rate_err = _rate_limit_error(ctx)
    if rate_err is not None:
        return rate_err
    page = max(1, int(page))
    page_size = max(1, min(int(page_size), 200))
    params: dict[str, Any] = {"page": page, "page_size": page_size}
    if category:
        params["category"] = category
    data = await _safe_call(_api_request("GET", "/api/v1/news", params=params))
    if _is_error(data):
        return data
    items = [
        {
            "id": a.get("id"),
            "title_en": a.get("title_en"),
            "title_zh": a.get("title_zh"),
            "slug": a.get("slug"),
            "category": a.get("category"),
            "cover_url": a.get("cover_url"),
            "published_at": a.get("published_at"),
        }
        for a in data.get("items") or []
        if isinstance(a, dict)
    ]
    return {
        "items": items,
        "total": data.get("total", len(items)),
        "page": data.get("page", page),
        "page_size": data.get("page_size", page_size),
    }


@mcp.tool(
    name="stats_summary",
    description="Homepage statistics summary (read-only).",
)
async def stats_summary(
    release_id: int | None = None, ctx: Context | None = None
) -> dict[str, Any]:
    """GET {API_BASE}/api/v1/stats/dashboard → dashboard counters."""
    rate_err = _rate_limit_error(ctx)
    if rate_err is not None:
        return rate_err
    data = await _safe_call(
        _api_request("GET", "/api/v1/stats/dashboard", release_id=release_id)
    )
    if _is_error(data):
        return data
    return {
        "total_variants": data.get("total_variants"),
        "total_genes": data.get("total_genes"),
        "total_mutant_lines": data.get("total_mutant_lines"),
        "total_phenotypes": data.get("total_phenotypes"),
        "assemblies_count": data.get("assemblies_count"),
        "current_release": data.get("current_release"),
        "last_updated": data.get("last_updated"),
    }


@mcp.tool(
    name="seqfetch",
    description=(
        "Extract sequences from an explicit assembly: "
        "{'assembly': ..., 'genes': [...]} batch mode or "
        "{'assembly': ..., 'region': 'chr1:1000-2000'} interval mode "
        "(read-only)."
    ),
)
async def seqfetch(
    genes: list[str] | None = None,
    assembly: str | None = None,
    region: str | None = None,
    ctx: Context | None = None,
) -> dict[str, Any]:
    """POST {API_BASE}/api/v1/tools/seqfetch → FASTA / download URL."""
    rate_err = _rate_limit_error(ctx)
    if rate_err is not None:
        return rate_err
    payload: dict[str, Any] = {}
    if assembly:
        payload["assembly"] = assembly
    if genes:
        payload["genes"] = genes[:200]
    if region:
        payload["region"] = region
    data = await _safe_call(_api_request("POST", "/api/v1/tools/seqfetch", payload=payload))
    if _is_error(data):
        return data
    return {
        "format": data.get("format"),
        "assembly": assembly,
        "sequence": data.get("sequence"),
        "count": data.get("count", 0),
        "truncated": data.get("truncated", False),
        "missing": data.get("missing") or [],
        "download_url": data.get("download_url"),
        "expires_in": data.get("expires_in"),
    }


@mcp.tool(
    name="blast_submit",
    description=(
        "Submit a BLAST job (write). NCBI BLAST+ is the default engine; "
        "pass engine='diamond' explicitly for DIAMOND. Asynchronous: returns a job handle "
        "plus a submitter_token that proves ownership for later polls "
        "(blast_job_status). Requires the write bearer "
        "token; quota 10 submissions/hour/client."
    ),
)
async def blast_submit(
    query_sequence: str,
    program: str = "blastp",
    engine: str = "ncbi_blast",
    database: str | None = None,
    database_id: int | None = None,
    parameters: dict[str, Any] | None = None,
    ctx: Context | None = None,
) -> dict[str, Any]:
    """POST {API_BASE}/api/v1/blast/jobs → {job_id, status, submitter_token}."""
    scope_err = _write_scope_error()
    if scope_err is not None:
        return scope_err
    rate_err = _rate_limit_error(ctx, submit_quota=True)
    if rate_err is not None:
        return rate_err
    payload: dict[str, Any] = {
        "engine": engine,
        "program": program,
        "query_sequence": query_sequence,
    }
    if database:
        payload["database"] = database
    if database_id is not None:
        payload["database_id"] = database_id
    if parameters:
        payload["parameters"] = parameters
    data = await _safe_call(
        _api_request("POST", "/api/v1/blast/jobs", payload=payload)
    )
    if _is_error(data):
        return data

    job_id = data.get("job_id")
    submitter_token = uuid.uuid4().hex
    if job_id:
        await _bind_job(str(job_id), submitter_token)
    return {
        "job_id": job_id,
        "status": data.get("status"),
        "engine": data.get("engine", engine),
        "program": data.get("program"),
        "database_id": data.get("database_id"),
        "submitted_at": data.get("submitted_at"),
        "submitter_token": submitter_token,
        "poll": "blast_job_status",
    }


@mcp.tool(
    name="blast_job_status",
    description=(
        "Poll the status of a BLAST job previously submitted via "
        "blast_submit (write-category). Pass the submitter_token returned "
        "by blast_submit; jobs cannot be read across submitter tokens "
        "(IDOR protection)."
    ),
)
async def blast_job_status(
    job_id: str, submitter_token: str, ctx: Context | None = None
) -> dict[str, Any]:
    """GET {API_BASE}/api/v1/blast/jobs/{job_id} (ownership-checked)."""
    rate_err = _rate_limit_error(ctx)
    if rate_err is not None:
        return rate_err
    denied = await _check_ownership(job_id, submitter_token)
    if denied is not None:
        return denied
    data = await _safe_call(
        _api_request("GET", f"/api/v1/blast/jobs/{job_id}")
    )
    if _is_error(data):
        return data
    return {
        "job_id": data.get("job_id"),
        "status": data.get("status"),
        "program": data.get("program"),
        "submitted_at": data.get("submitted_at"),
        "started_at": data.get("started_at"),
        "completed_at": data.get("completed_at"),
        "error_message": data.get("error_message"),
        "result_url": data.get("result_url"),
    }


# `analyses_query` was removed here. It required a `submitter_token` that only
# `blast_submit` ever issues, while the job id it polls belongs to an analysis
# submitted through the web console — so the ownership check could never pass and
# the tool answered `forbidden` every time. The public analysis pages are gone
# (ADR-0013) and no MCP tool submits an analysis, so there was no caller that
# could have used it. A tool that can only fail is worse than an absent one: it
# costs a round trip and teaches the model the capability exists.
#
# If analysis jobs return to the MCP surface, the entry point is a submit tool
# that registers ownership, not a poller without one.

# ---------------------------------------------------------------------------
# Entrypoint
# ---------------------------------------------------------------------------


# ---------------------------------------------------------------------------
# Resources (read-only views of the public API)
# ---------------------------------------------------------------------------
#
# A resource is a URI a client can attach to a conversation. Each one is a thin
# read over the same endpoint its tool already uses -- no new semantics, no new
# permissions, and the same released-and-public-only visibility the API applies.


@mcp.resource("soymutdb://release/active")
async def release_active_resource() -> dict[str, Any]:
    """The release the public site is currently serving."""
    data = await _safe_call(_api_request("GET", "/api/v1/releases/active"))
    if _is_error(data):
        return data
    return {
        "id": data.get("id"),
        "version": data.get("version"),
        "name": data.get("name"),
        "published_at": data.get("published_at"),
    }


@mcp.resource("soymutdb://gene/{gene_id}")
async def gene_resource(gene_id: str) -> dict[str, Any]:
    """One gene record, by public accession."""
    return await gene_by_id(gene_id)


@mcp.resource("soymutdb://stats/summary")
async def stats_resource() -> dict[str, Any]:
    """Catalogue totals for the active release."""
    return await stats_summary()


@mcp.resource("soymutdb://news")
async def news_resource() -> dict[str, Any]:
    """Published news items, newest first."""
    return await news_list()


# ---------------------------------------------------------------------------
# Prompts (guidance only -- they carry no data)
# ---------------------------------------------------------------------------


@mcp.prompt()
def gene_lookup(gene_id: str = "") -> str:
    """How to look up a gene and read its coordinates."""
    target = f" for `{gene_id}`" if gene_id else ""
    return (
        f"Look up the gene{target} with the `gene_by_id` tool.\n\n"
        "Read the answer as follows:\n"
        "- `assembly_name` and `release_name` give the coordinate namespace; v4 and v5\n"
        "  are separate namespaces and a position only means something inside one.\n"
        "- `chromosome`, `start`, `end`, `strand` are 1-based inclusive coordinates.\n"
        "- A count rendered as `null` means the API did not report it -- it is not zero.\n"
        "  Never state a count the API did not return."
    )


@mcp.prompt()
def variant_region(
    assembly_id: str = "", chromosome: str = "", start: str = "", end: str = ""
) -> str:
    """How to query variants in a region and read the envelope."""
    example = (
        f"assembly_id={assembly_id}, chromosome={chromosome}, start={start}, end={end}"
        if all([assembly_id, chromosome, start, end])
        else "your assembly_id, chromosome, start and end"
    )
    return (
        f"Call `variant_by_region` with {example}.\n\n"
        "The response is paginated: follow `next_cursor` until it is null rather than\n"
        "assuming the first page is the whole result. Coordinates are 1-based inclusive\n"
        "and scoped to one assembly; do not compare positions across assemblies."
    )


@mcp.prompt()
def blast_submission(program: str = "blastn") -> str:
    """How to submit a BLAST job and follow it to completion."""
    return (
        f"Submit with `blast_submit` using program `{program}`. The call returns a\n"
        "`job_id` and a `submitter_token`.\n\n"
        "Keep the token: `blast_job_status` refuses a job that is not bound to the token\n"
        "you present, and that refusal is deliberate (it prevents reading someone else's\n"
        "job). Poll with the same token until `status` is `succeeded` or `failed`; on\n"
        "`failed`, report `error_message` verbatim instead of guessing a cause."
    )


def main() -> None:
    """Run the FastMCP server over Streamable HTTP."""
    parser = argparse.ArgumentParser(
        prog="soymutdb-mcp",
        description="SoyMutDB MCP server (Streamable HTTP).",
    )
    # Loopback by default: a developer running this locally should not expose
    # the service to their network by accident. The container image passes
    # `--host 0.0.0.0`, which is the deliberate opt-in for that environment.
    parser.add_argument(
        "--host",
        default=os.environ.get("SOYMUTDB_MCP_HOST", "127.0.0.1"),
        help="bind address (the container image sets 0.0.0.0 explicitly)",
    )
    parser.add_argument("--port", type=int, default=9000, help="bind port")
    # stdio is the transport an editor-spawned MCP client speaks: the process
    # reads requests on stdin and writes responses on stdout, with no socket at
    # all. streamable-http stays the default because the container deployment
    # reaches the server over the network.
    parser.add_argument(
        "--transport",
        choices=("streamable-http", "stdio"),
        default=os.environ.get("SOYMUTDB_MCP_TRANSPORT", "streamable-http"),
        help="MCP transport (stdio ignores --host/--port)",
    )
    args = parser.parse_args()
    if args.transport == "stdio":
        mcp.run(transport="stdio")
        return
    mcp.run(transport="streamable-http", host=args.host, port=args.port)


if __name__ == "__main__":
    main()
