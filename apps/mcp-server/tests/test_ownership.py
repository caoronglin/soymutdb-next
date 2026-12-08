"""Distributed job ownership: first-writer-wins, TTL, and fail-closed reads.

The IDOR guard is only as good as the binding behind it. These cover the three
properties that make the binding trustworthy across replicas.
"""

from __future__ import annotations

import pytest

from mcp_server.ownership import MemoryOwnership, RedisOwnership, get_ownership_store

pytestmark = pytest.mark.asyncio


async def test_memory_bind_is_first_writer_wins() -> None:
    """A replayed submission must not re-point an existing job at a new token."""
    store = MemoryOwnership()
    assert await store.bind("job-1", "token-a") is True
    assert await store.bind("job-1", "token-b") is False
    assert await store.bound_token("job-1") == "token-a"


async def test_memory_binding_expires() -> None:
    store = MemoryOwnership(ttl_seconds=0)
    await store.bind("job-1", "token-a")
    # ttl 0 means the record is already past its expiry on the next read.
    assert await store.bound_token("job-1") is None


async def test_memory_unbound_job_reads_as_none() -> None:
    assert await MemoryOwnership().bound_token("never-submitted") is None


class _FakeRedis:
    """Minimal async Redis surface: set(nx, ex) and get."""

    def __init__(self) -> None:
        self.rows: dict[str, str] = {}
        self.fail = False

    async def set(self, key, value, *, nx=False, ex=None):
        if self.fail:
            raise RuntimeError("redis down")
        if nx and key in self.rows:
            return None
        self.rows[key] = value
        return True

    async def get(self, key):
        if self.fail:
            raise RuntimeError("redis down")
        return self.rows.get(key)


async def test_redis_bind_and_read_round_trip() -> None:
    store = RedisOwnership(_FakeRedis())
    assert await store.bind("job-1", "token-a") is True
    assert await store.bound_token("job-1") == "token-a"


async def test_redis_bind_is_first_writer_wins() -> None:
    store = RedisOwnership(_FakeRedis())
    await store.bind("job-1", "token-a")
    assert await store.bind("job-1", "token-b") is False
    assert await store.bound_token("job-1") == "token-a"


async def test_redis_read_fails_closed_when_the_backend_is_down() -> None:
    """An unreadable binding must never widen access.

    It returns None, which the caller turns into `forbidden` — indistinguishable
    from an unbound job, so an outage reveals nothing about a job's existence.
    """
    client = _FakeRedis()
    store = RedisOwnership(client)
    await store.bind("job-1", "token-a")
    client.fail = True
    assert await store.bound_token("job-1") is None


async def test_redis_bind_refuses_when_the_backend_is_down() -> None:
    client = _FakeRedis()
    client.fail = True
    assert await RedisOwnership(client).bind("job-1", "token-a") is False


async def test_an_injected_client_is_always_used() -> None:
    client = _FakeRedis()
    store = await get_ownership_store(redis_client=client)
    assert isinstance(store, RedisOwnership)


async def test_an_empty_url_selects_memory() -> None:
    assert isinstance(await get_ownership_store(redis_url=""), MemoryOwnership)


async def test_an_unreachable_url_falls_back_to_memory() -> None:
    store = await get_ownership_store(redis_url="redis://127.0.0.1:1/0")
    assert isinstance(store, MemoryOwnership)
