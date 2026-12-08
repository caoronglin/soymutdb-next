"""SoyMutDB FastAPI application entry point.

Mounts the real modular v1 router (no placeholder routes), configures
middleware, exception handlers, and lifespan startup/shutdown.
"""

from __future__ import annotations

import asyncio
from collections.abc import AsyncIterator
from contextlib import asynccontextmanager
from typing import Any, cast

import structlog
from fastapi import FastAPI, HTTPException
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.openapi.utils import get_openapi
from fastapi.responses import ORJSONResponse
from starlette.middleware.base import BaseHTTPMiddleware, RequestResponseEndpoint
from starlette.requests import Request
from starlette.responses import Response
from starlette.types import ASGIApp, ExceptionHandler

from .api.v1.router import api_router
from .core.config import get_settings
from .core.database import close_db
from .core.exceptions import (
    SoyMutDBError,
    error_code_catalog,
    error_status_contract,
    http_exception_handler,
    soy_mut_db_exception_handler,
    unhandled_exception_handler,
    validation_exception_handler,
)
from .core.metrics import get_metrics_app
from .core.middleware import MetricsMiddleware, RateLimitMiddleware, RequestIdMiddleware
from .core.outbox_dispatcher import start_dispatcher
from .schemas.error import ErrorDetail, ErrorResponse, FieldError, ValidationErrorResponse

logger = structlog.get_logger(__name__)
settings = get_settings()


# ---------------------------------------------------------------------------
# OpenAPI metadata
# ---------------------------------------------------------------------------

OPENAPI_DESCRIPTION = """
SoyMutDB API — high-performance multi-species genomic variant platform
(soybean currently the default species).

## Error contract

Every error response uses the unified envelope (see `ErrorResponse`):

```json
{
  "error": {"code": "not_found", "message": "...", "details": {}},
  "request_id": "…",
  "status_code": 404
}
```

- `request_id` is always present and echoed in the `X-Request-ID` header.
- `x-error-codes` lists every stable `error.code`, and `x-error-status` binds
  each code to the HTTP status that emits it. A generic `HTTPException` without
  a dedicated domain code uses the `http_error` fallback (400/413/500/503 and
  other unmapped statuses).
- Validation failures (422) additionally return a field-level `errors` array
  (`ValidationErrorResponse`); internal framework structures are never
  exposed.
- 500 responses never include stack traces, SQL, paths, or exception text.

## Authentication

- **Bearer**: JWT access tokens via `Authorization: Bearer <token>`
  (obtained from `POST /api/v1/auth/login`).
- **Cookie**: refresh sessions use the HttpOnly `soymutdb_refresh` cookie
  (path-scoped to `/api/v1/auth`) for `POST /api/v1/auth/refresh` and
  `POST /api/v1/auth/logout`.
"""

OPENAPI_TAGS = [
    {"name": "health", "description": "Liveness / readiness probes."},
    {"name": "auth", "description": "Registration, login, token refresh, logout, profile."},
    {"name": "stats", "description": "Public statistics and dashboard aggregates."},
    {
        "name": "admin",
        "description": "Administrator-only operations (audit logs, config, dashboard).",
    },
    {"name": "analytics", "description": "Behavioural analytics tracking and summaries."},
    {"name": "widgets", "description": "Dashboard widgets and layouts."},
    {
        "name": "admin-content",
        "description": "Administrator content pages and page-builder migration.",
    },
    {
        "name": "admin-data-views",
        "description": "Administrator saved multi-view presentations over public data.",
    },
    {"name": "admin-features", "description": "Administrator feature-flag configuration."},
    {
        "name": "admin-import-studio",
        "description": "Administrator import-studio dataset versions and drafts.",
    },
    {"name": "admin-imports", "description": "Administrator import job management."},
    {"name": "admin-media", "description": "Administrator media library."},
    {"name": "admin-modules", "description": "Administrator module inspection and templates."},
    {"name": "admin-news", "description": "Administrator news administration."},
    {
        "name": "admin-page-builder",
        "description": "Administrator page-builder registry and templates.",
    },
    {"name": "admin-plugins", "description": "Administrator plugin state."},
    {
        "name": "admin-publication",
        "description": "Administrator publication targets and requests.",
    },
    {"name": "admin-publications", "description": "Administrator publication records."},
    {"name": "admin-settings", "description": "Administrator site settings and schema."},
    {
        "name": "admin-species-instances",
        "description": "Administrator species-instance configuration.",
    },
    {"name": "admin-static", "description": "Administrator static-site build triggers."},
    {"name": "admin-table-views", "description": "Administrator table-view templates."},
    {"name": "admin-uploads", "description": "Administrator presigned upload workflow."},
    {"name": "analyses", "description": "Analysis jobs and uploads."},
    {"name": "assemblies", "description": "Genome assemblies and chromosomes."},
    {"name": "blast", "description": "BLAST databases and jobs."},
    {"name": "capabilities", "description": "Public capability discovery."},
    {"name": "comparative", "description": "Comparative genomics families and comparisons."},
    {"name": "content", "description": "Public content snapshots, news and downloads."},
    {"name": "expression", "description": "Gene expression libraries and measurements."},
    {
        "name": "exports",
        "description": "Unified whitelist query builder over the export pipeline.",
    },
    {"name": "genes", "description": "Gene search and gene structure."},
    {"name": "gwas", "description": "GWAS uploads and jobs."},
    {"name": "homologs", "description": "Gene homolog lookup and search."},
    {"name": "jobs", "description": "Job event stream."},
    {"name": "local-test-preview", "description": "Local test-preview sample data."},
    {"name": "mutants", "description": "Mutant lines and phenotypes."},
    {"name": "news", "description": "Public news listing."},
    {"name": "notifications", "description": "User notifications."},
    {"name": "ontology", "description": "Ontology terms and relationship graph."},
    {"name": "page-definitions", "description": "Published routes and page definitions."},
    {"name": "releases", "description": "Data releases."},
    {"name": "search", "description": "Global and authorized internal search."},
    {"name": "seed-requests", "description": "Seed requests and demand counts."},
    {"name": "seeds", "description": "Seed inventory and requests."},
    {"name": "site", "description": "Public site branding and content."},
    {"name": "sra", "description": "SRA run metadata and demo samples."},
    {"name": "table-views", "description": "Table view retrieval."},
    {"name": "tools", "description": "Genomic analysis tools."},
    {"name": "tracks", "description": "Genome browser tracks and configuration."},
    {"name": "variants", "description": "Variant search and export."},
]

# Explicit per-operation pagination behavior.  The homolog endpoint retains its
# legacy offset fallback, so it must not be advertised as keyset-only.
PAGINATION_CONTRACTS: dict[tuple[str, str], dict[str, str | bool]] = {
    ("/api/v1/homologs/search", "get"): {
        "mode": "keyset-optional",
        "cursor_parameter": "cursor",
        "next_cursor_field": "next_cursor",
        "has_more_field": "has_more",
        "cursor_is_exclusive": True,
        "fallback": "offset",
    },
}

# Only login has a *documented* 429 operation.  The global request limiter
# (see ``core/middleware.py``) can reject any request with the same error
# envelope, but the OpenAPI contract is not extended here: the generated
# client would have to be regenerated in the same change.
RATE_LIMITED_OPERATIONS = {("/api/v1/auth/login", "post")}


def _build_openapi_schema(app: FastAPI) -> dict[str, Any]:
    """Build the OpenAPI schema with the unified error contract.

    Injects the error schemas into ``components.schemas``, documents the
    security schemes (bearer + refresh cookie), and attaches the 422/500
    error responses to every path operation.
    """
    if app.openapi_schema is not None:
        return app.openapi_schema

    schema = get_openapi(
        title=app.title,
        version=app.version,
        openapi_version=app.openapi_version,
        description=app.description,
        routes=app.routes,
        webhooks=app.webhooks.routes,
        tags=app.openapi_tags,
        servers=app.servers,
        separate_input_output_schemas=getattr(
            app, "separate_input_output_schemas", True
        ),
    )

    components = schema.setdefault("components", {})
    components.setdefault("schemas", {}).update(
        {
            "ErrorDetail": ErrorDetail.model_json_schema(
                ref_template="#/components/schemas/{model}"
            ),
            "ErrorResponse": ErrorResponse.model_json_schema(
                ref_template="#/components/schemas/{model}"
            ),
            "FieldError": FieldError.model_json_schema(
                ref_template="#/components/schemas/{model}"
            ),
            "ValidationErrorResponse": ValidationErrorResponse.model_json_schema(
                ref_template="#/components/schemas/{model}"
            ),
        }
    )

    security_schemes = components.setdefault("securitySchemes", {})
    if "HTTPBearer" in security_schemes:
        security_schemes["HTTPBearer"]["description"] = (
            "JWT access token. Obtain one via POST /api/v1/auth/login "
            "and send it as `Authorization: Bearer <token>`."
        )
    security_schemes.setdefault(
        "refreshCookie",
        {
            "type": "apiKey",
            "in": "cookie",
            "name": settings.refresh_cookie_name,
            "description": (
                "HttpOnly refresh session cookie (path-scoped to /api/v1/auth); "
                "used by POST /api/v1/auth/refresh and /logout."
            ),
        },
    )

    # Publish behavior contracts alongside the existing unified error schema.
    # x-error-codes lists the stable codes; x-error-status binds each code to
    # the HTTP status that emits it, including the generic HTTPException
    # fallback that has no dedicated domain exception class.
    schema["x-error-codes"] = error_code_catalog()
    schema["x-error-status"] = error_status_contract()

    # Document the unified error responses on every path operation.
    for path, path_item in schema.get("paths", {}).items():
        for method, operation in path_item.items():
            if not isinstance(operation, dict) or "responses" not in operation:
                continue
            if method.upper() in {"GET", "PUT", "DELETE"}:
                operation["x-idempotent"] = True
            pagination = PAGINATION_CONTRACTS.get((path, method))
            if pagination is not None:
                operation["x-pagination"] = pagination
            responses = operation["responses"]
            if (path, method) in RATE_LIMITED_OPERATIONS:
                responses.setdefault(
                    "429",
                    {
                        "description": (
                            "Rate limit exceeded; retry after the indicated number of "
                            "seconds."
                        ),
                        "headers": {
                            "Retry-After": {
                                "description": "Seconds until this login attempt may be retried.",
                                "schema": {"type": "integer", "minimum": 1},
                            }
                        },
                        "content": {
                            "application/json": {
                                "schema": {"$ref": "#/components/schemas/ErrorResponse"}
                            }
                        },
                    },
                )
            # The app registers ``validation_exception_handler`` for every
            # RequestValidationError, so a 422 always carries the unified
            # envelope plus the field-level ``errors`` array -- never FastAPI's
            # default ``HTTPValidationError`` (a flat ``detail`` list).  The
            # auto-generated 422 would otherwise win because ``get_openapi``
            # populates it first, and the generated TypeScript client would
            # type a response shape the server does not send.  A route may
            # still supply its own richer 422 description; only the schema is
            # corrected, so that prose is preserved.
            validation_response = {
                "content": {
                    "application/json": {
                        "schema": {
                            "$ref": "#/components/schemas/ValidationErrorResponse"
                        }
                    }
                },
            }
            current_422 = responses.get("422")
            if current_422 is None:
                responses["422"] = {
                    "description": "Validation Error",
                    **validation_response,
                }
            else:
                current_422.setdefault("description", "Validation Error")
                current_422.update(validation_response)
            responses.setdefault(
                "500",
                {
                    "description": "Internal Server Error",
                    "content": {
                        "application/json": {
                            "schema": {"$ref": "#/components/schemas/ErrorResponse"}
                        }
                    },
                },
            )

    app.openapi_schema = schema
    return schema


# ---------------------------------------------------------------------------
# Lifespan
# ---------------------------------------------------------------------------


@asynccontextmanager
async def lifespan(app: FastAPI) -> AsyncIterator[None]:
    """Startup and shutdown lifecycle.

    Database connections (PostgreSQL, Redis) are lazily initialised on first
    use; we only need to dispose them on shutdown.
    The transactional-outbox dispatcher runs as a background task and is
    cancelled on shutdown.
    """
    logger.info("api.startup", env=settings.app_env, debug=settings.debug)
    outbox_task = await start_dispatcher()
    try:
        yield
    finally:
        if outbox_task is not None:
            outbox_task.cancel()
            try:
                await outbox_task
            except asyncio.CancelledError:
                pass
        await close_db()
        logger.info("api.shutdown")


# ---------------------------------------------------------------------------
# Middleware
# ---------------------------------------------------------------------------


class SecurityHeadersMiddleware(BaseHTTPMiddleware):
    """Add security headers to all responses."""

    async def dispatch(
        self, request: Request, call_next: RequestResponseEndpoint
    ) -> Response:
        response = await call_next(request)
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Referrer-Policy"] = "strict-origin-when-cross-origin"
        response.headers["Permissions-Policy"] = (
            "geolocation=(), microphone=(), camera=()"
        )
        return response


# ---------------------------------------------------------------------------
# Application factory
# ---------------------------------------------------------------------------


def create_app() -> FastAPI:
    """Create and configure the FastAPI application."""
    app = FastAPI(
        title=settings.app_name,
        description=OPENAPI_DESCRIPTION,
        version="2.0.0",
        openapi_tags=OPENAPI_TAGS,
        default_response_class=ORJSONResponse,
        docs_url="/api/docs" if settings.debug else None,
        redoc_url="/api/redoc" if settings.debug else None,
        openapi_url="/api/openapi.json" if settings.debug else None,
        lifespan=lifespan,
    )

    # Custom OpenAPI: injects the unified error contract and security schemes.
    app.openapi = lambda: _build_openapi_schema(app)  # type: ignore[method-assign]

    # --- Middleware (order matters: outermost first) ---
    # NOTE: ``add_middleware`` inserts at the head of the stack, so the LAST
    # call is the OUTERMOST middleware.  The request rate limiter is added
    # first and therefore runs innermost, directly in front of the router:
    #   * ``MetricsMiddleware`` (outermost) still counts the requests the
    #     limiter rejects, so the 429/503 volume stays visible in
    #     Prometheus;
    #   * ``RequestIdMiddleware`` still supplies the request id that the
    #     error envelope echoes;
    #   * ``SecurityHeadersMiddleware`` and ``CORSMiddleware`` still add
    #     their headers to a rejected response, and preflight requests are
    #     still answered by ``CORSMiddleware`` itself.
    app.add_middleware(RateLimitMiddleware)
    app.add_middleware(
        CORSMiddleware,
        allow_origins=settings.cors_origins,
        allow_credentials=True,
        allow_methods=["GET", "POST", "PUT", "PATCH", "DELETE"],
        allow_headers=[
            "Accept",
            "Authorization",
            "Content-Type",
            "Range",
            "X-Requested-With",
            "X-Request-ID",
            "X-Blast-Token",
            "X-SoyMutDB-Release",
        ],
    )
    app.add_middleware(GZipMiddleware, minimum_size=1024)
    app.add_middleware(SecurityHeadersMiddleware)
    app.add_middleware(RequestIdMiddleware)
    # Outermost: records every request (incl. rejected ones) for Prometheus.
    app.add_middleware(MetricsMiddleware)

    # The limiter may only be switched off outside production (production
    # refuses to start with it disabled).  Make the state visible in the
    # startup log so a disabled limiter is never a silent surprise.
    logger.info(
        "api.rate_limit",
        env=settings.app_env,
        enabled=settings.rate_limit_enabled,
        benchmark_mode=settings.benchmark_mode,
        public_read_per_minute=settings.public_read_rate_limit_per_minute,
        write_per_minute=settings.write_rate_limit_per_minute,
    )

    # --- Exception handlers ---
    #
    # Starlette types the handler as accepting *any* Exception (so one handler
    # can cover both HTTP and WebSocket), while each of ours narrows the second
    # parameter to the class it is registered for. The casts state that
    # narrowing; the runtime dispatch still only calls a handler for the class
    # it is registered against.
    app.add_exception_handler(SoyMutDBError, cast(ExceptionHandler, soy_mut_db_exception_handler))
    app.add_exception_handler(HTTPException, cast(ExceptionHandler, http_exception_handler))
    app.add_exception_handler(
        RequestValidationError, cast(ExceptionHandler, validation_exception_handler)
    )
    app.add_exception_handler(Exception, unhandled_exception_handler)

    # --- Routes ---
    app.include_router(api_router, prefix=settings.api_v1_prefix)

    # Prometheus metrics endpoint
    app.mount("/metrics", cast(ASGIApp, get_metrics_app()))

    # Root health check
    @app.get("/health", tags=["health"])
    async def root_health() -> dict[str, str]:
        return {"status": "ok", "service": "soymutdb-api"}

    return app


app = create_app()
