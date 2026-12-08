"""Distributed BLAST job ownership.

A submitted job is bound to the ``submitter_token`` that created it, and every
poll is refused unless the caller presents that same token. The binding used to
live in a process-local dict, which is correct on one replica and wrong on two:
a job submitted through replica A is unbound on replica B, so a legitimate
caller is refused while a stolen token is refused *for the wrong reason* -- both
look like ``forbidden`` and neither tells an operator the topology is broken.

Redis makes the binding shared. The rules:

* ``bind`` is first-writer-wins (``SET NX``) so replaying a submission cannot
  re-point an existing job at a different token.
* Every binding carries a TTL. An ownership record that outlives the job it
  protects is a slow leak, and a job result expires long before it would.
* A backend failure **refuses the read**. Losing the binding must never widen
  access, so an unavailable Redis fails closed exactly like an unknown job --
  the two are indistinguishable to the caller by design: neither reveals
  whether the job exists.
"""

from __future__ import annotations

import logging
import os
import time
from typing import Any

try:  # redis is an optional runtime dependency, as it is for the limiter
    import redis.asyncio as aioredis
except ImportError:  # pragma: no cover - exercised only where deps are missing
    aioredis = None  # type: ignore[assignment]

logger = logging.getLogger("mcp.ownership")

#: How long a binding survives. Matches the default ``CELERY_RESULT_EXPIRES``
#: window the poll tools already assume; a job that outlives it is unresumable
#: through this server anyway.
DEFAULT_TTL_SECONDS = 7 * 24 * 60 * 60

_KEY_PREFIX = "soymutdb:mcp:job-owner:"


class MemoryOwnership:
    """In-memory backend, for a single replica and for tests."""

    def __init__(self, ttl_seconds: int = DEFAULT_TTL_SECONDS) -> None:
        self._ttl = ttl_seconds
        self._rows: dict[str, tuple[str, float]] = {}

    async def bind(self, job_id: str, token: str) -> bool:
        """Record *token* as the owner. Returns False if already bound."""
        now = time.monotonic()
        existing = self._rows.get(job_id)
        if existing is not None and existing[1] > now:
            return False
        self._rows[job_id] = (token, now + self._ttl)
        return True

    async def bound_token(self, job_id: str) -> str | None:
        """The owning token, or None when unbound, expired, or unavailable."""
        row = self._rows.get(job_id)
        if row is None:
            return None
        token, expires = row
        if expires <= time.monotonic():
            self._rows.pop(job_id, None)
            return None
        return token


class RedisOwnership:
    """Redis-backed backend shared by every replica."""

    def __init__(self, client: Any, ttl_seconds: int = DEFAULT_TTL_SECONDS) -> None:
        self._client = client
        self._ttl = ttl_seconds

    @staticmethod
    def _key(job_id: str) -> str:
        return f"{_KEY_PREFIX}{job_id}"

    async def bind(self, job_id: str, token: str) -> bool:
        try:
            stored = await self._client.set(
                self._key(job_id), token, nx=True, ex=self._ttl
            )
        except Exception as exc:  # noqa: BLE001 - any backend error refuses
            logger.warning("job ownership bind failed for %s: %s", job_id, exc)
            return False
        return bool(stored)

    async def bound_token(self, job_id: str) -> str | None:
        try:
            value = await self._client.get(self._key(job_id))
        except Exception as exc:  # noqa: BLE001 - any backend error refuses
            # Fail closed: an unreadable binding is treated exactly like an
            # unbound job, so an outage can never widen access.
            logger.warning("job ownership read failed for %s: %s", job_id, exc)
            return None
        return value if isinstance(value, str) else None


def _env_redis_url() -> str:
    return os.environ.get("SOYMUTDB_MCP_REDIS_URL") or os.environ.get(
        "SOYMUTDB_REDIS_URL"
    ) or ""


async def get_ownership_store(
    *,
    redis_url: str | None = None,
    redis_client: Any | None = None,
    ttl_seconds: int = DEFAULT_TTL_SECONDS,
) -> MemoryOwnership | RedisOwnership:
    """Build the ownership store, preferring Redis when it is reachable.

    Mirrors ``ratelimit.get_limiter``: an injected client is always used, an
    empty URL means memory, and an unreachable URL falls back to memory with a
    warning *and a warning is the whole point* -- silently running two replicas
    on separate in-memory registries is the failure this module exists to stop.
    """
    if redis_client is not None:
        return RedisOwnership(redis_client, ttl_seconds)
    url = _env_redis_url() if redis_url is None else redis_url
    if not url:
        return MemoryOwnership(ttl_seconds)
    if aioredis is None:  # pragma: no cover - deps missing
        logger.warning("redis package not installed; using in-memory job ownership")
        return MemoryOwnership(ttl_seconds)
    try:
        client = aioredis.Redis.from_url(
            url, socket_connect_timeout=0.5, socket_timeout=1.0, decode_responses=True
        )
        await client.ping()
    except Exception as exc:  # noqa: BLE001 - fall back, but say so loudly
        logger.warning(
            "job ownership: %s unreachable (%s); using in-memory registry, which "
            "is only correct on a single replica",
            url,
            exc,
        )
        return MemoryOwnership(ttl_seconds)
    return RedisOwnership(client, ttl_seconds)


__all__ = [
    "DEFAULT_TTL_SECONDS",
    "MemoryOwnership",
    "RedisOwnership",
    "get_ownership_store",
]
