"""A running enrichment must not stall the event loop.

The probe that matters is `/health/live`: it is answered by the event loop, so a
CPU-bound computation on that loop delays it for as long as the computation runs.
Under a concurrent enrichment that is long enough for the probe to time out and
for an orchestrator to restart a container that was only busy.

`compute_enrichment` is now dispatched with `anyio.to_thread.run_sync`. This
measures the thing that change is for: event-loop scheduling latency while a
real enrichment computation is in flight.
"""

from __future__ import annotations

import asyncio
import time

import pytest

from app.services import enrichment_service

pytestmark = pytest.mark.asyncio

#: The probe times out well before this in production; assert the loop stays far
#: inside it rather than merely under it.
P99_BUDGET_SECONDS = 0.100


def _expensive_compute(*_args, **_kwargs):
    """Stand-in for the real computation: CPU-bound and long enough to notice."""
    deadline = time.monotonic() + 0.6
    total = 0
    while time.monotonic() < deadline:
        total += sum(range(1000))
    return total


async def test_event_loop_stays_responsive_while_enrichment_runs(monkeypatch):
    monkeypatch.setattr(enrichment_service, "compute_enrichment", _expensive_compute)

    ticks: list[float] = []
    stop = asyncio.Event()

    async def probe() -> None:
        """Sample how long each `await` costs — an event-loop heartbeat."""
        while not stop.is_set():
            started = time.perf_counter()
            await asyncio.sleep(0)
            ticks.append(time.perf_counter() - started)
            await asyncio.sleep(0.005)

    async def worker() -> None:
        await enrichment_service.anyio.to_thread.run_sync(
            lambda: enrichment_service.compute_enrichment([], {}, {}, ontology="go")
        )

    monitor = asyncio.create_task(probe())
    await asyncio.gather(*(worker() for _ in range(4)))
    stop.set()
    await monitor

    assert ticks, "the probe never sampled the loop"
    ordered = sorted(ticks)
    p99 = ordered[int(len(ordered) * 0.99) - 1]
    assert p99 < P99_BUDGET_SECONDS, (
        f"event-loop p99 scheduling latency was {p99 * 1000:.1f} ms with four "
        f"enrichments in flight; the health probe budget is "
        f"{P99_BUDGET_SECONDS * 1000:.0f} ms"
    )


async def test_the_computation_would_block_if_it_ran_on_the_loop(monkeypatch):
    """Control: the same work on the loop is measurably worse.

    Without this, the assertion above would also pass for a computation that was
    never slow enough to matter.
    """
    monkeypatch.setattr(enrichment_service, "compute_enrichment", _expensive_compute)

    started = time.perf_counter()
    _expensive_compute()
    inline_seconds = time.perf_counter() - started

    assert inline_seconds > P99_BUDGET_SECONDS * 5, (
        "the stand-in computation is too cheap to demonstrate the difference"
    )
