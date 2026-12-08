#!/usr/bin/env python3
# pyright: reportMissingImports=false
# The runtime inserts apps/api on sys.path below; the LSP has no workspace root
# for that dynamic import path, so resolve it explicitly in the runner instead.
"""End-to-end ``seed_release_data.py --write`` rehearsal against real PostgreSQL.

The synthetic fixture is explicitly labelled as a rehearsal fixture. It proves
the adapter, provenance and release lifecycle mechanics; it is never presented
as an authoritative biological release.

Run with ``SOYMUTDB_PG_MIGRATION_TEST_DATABASE_URL`` set (or via
``scripts/verify-seed-write-rehearsal.sh``).
"""

from __future__ import annotations

import asyncio
import json
import os
import subprocess
import sys
import tempfile
import uuid
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import async_sessionmaker, create_async_engine
from sqlalchemy.pool import NullPool
from sqlalchemy.schema import CreateSchema, DropSchema

ROOT = Path(__file__).resolve().parents[1]
API = ROOT / "apps" / "api"
sys.path.insert(0, str(API))

from app.models.auth import AuditLog
from app.models.base import Base
from app.models.content import Release, ReleaseStatus
from app.models.data_publishing import (
    ActiveRelease,
    DataSet,
    Provenance,
    ReleaseDataSet,
)
from app.models.genomic import Assembly, Chromosome, Exon, Gene, GeneAlias, Transcript
from app.models.outbox import OutboxEvent
from app.models.variant import MutantLine
from app.models.variant_facts import variant_facts
from app.services import release_service

FIXTURE = API / "tests" / "fixtures" / "seed-rehearsal"
CLI = ROOT / "scripts" / "seed_release_data.py"
MANIFEST = {"version": "2.0.0", "provenance": {"source": "seed-write-rehearsal"}}
READINESS = {"jbrowse": True, "blast": True, "downloads": True, "api": True}


async def _no_cache_invalidation(*_args, **_kwargs) -> int:
    return 0


async def _counts(sessions, release_id: int) -> dict[str, int]:
    async with sessions() as db:
        assembly = (await db.execute(select(Assembly).where(Assembly.release_id == release_id))).scalar_one()
        assembly_id = int(assembly.id)
        dataset = (await db.execute(select(DataSet).where(DataSet.release_id == release_id))).scalar_one()
        return {
            "chromosomes": int(
                (await db.execute(select(func.count()).select_from(Chromosome).where(Chromosome.assembly_id == assembly_id))).scalar_one()
            ),
            "genes": int(
                (await db.execute(select(func.count()).select_from(Gene).where(Gene.assembly_id == assembly_id))).scalar_one()
            ),
            "transcripts": int(
                (await db.execute(select(func.count()).select_from(Transcript).join(Gene).where(Gene.assembly_id == assembly_id))).scalar_one()
            ),
            "exons": int((await db.execute(select(func.count()).select_from(Exon))).scalar_one()),
            "aliases": int((await db.execute(select(func.count()).select_from(GeneAlias))).scalar_one()),
            "mutants": int(
                (await db.execute(select(func.count()).select_from(MutantLine).where(MutantLine.release_id == release_id))).scalar_one()
            ),
            "variants": int(
                (await db.execute(select(func.count()).select_from(variant_facts).where(variant_facts.c.release_id == release_id))).scalar_one()
            ),
            "provenance": int(
                (await db.execute(select(func.count()).select_from(Provenance).where(Provenance.data_set_id == dataset.id))).scalar_one()
            ),
            "release_data_sets": int(
                (await db.execute(select(func.count()).select_from(ReleaseDataSet).where(ReleaseDataSet.release_id == release_id))).scalar_one()
            ),
        }


async def main() -> int:
    url = os.environ.get("SOYMUTDB_PG_MIGRATION_TEST_DATABASE_URL")
    if not url:
        print("seed-write-rehearsal: BLOCKED: SOYMUTDB_PG_MIGRATION_TEST_DATABASE_URL is required")
        return 2

    schema = "seed_write_rehearsal_" + uuid.uuid4().hex[:10]
    engine = create_async_engine(
        url, poolclass=NullPool, connect_args={"server_settings": {"search_path": schema}}
    )
    async with engine.begin() as conn:
        await conn.execute(CreateSchema(schema))
        await conn.run_sync(Base.metadata.create_all)
    sessions = async_sessionmaker(engine, expire_on_commit=False)
    release_service.delete_prefix = _no_cache_invalidation  # type: ignore[assignment]

    try:
        async with sessions() as db:
            prior = Release(
                version="rehearsal-prior",
                name="rehearsal prior",
                status=ReleaseStatus.PUBLISHED.value,
                active_at=datetime(2026, 1, 1, tzinfo=UTC),
                manifest={"version": "rehearsal-prior", "provenance": {"source": "rehearsal"}},
            )
            db.add(prior)
            await db.flush()
            db.add(ActiveRelease(id=1, release_id=prior.id))
            await db.commit()

        version = "rehearsal-" + uuid.uuid4().hex[:10]
        manifest_out = Path(os.environ.get("SOYMUTDB_SEED_EVIDENCE_DIR", tempfile.gettempdir())) / f"seed-{version}.json"
        env = {
            **os.environ,
            "SOYMUTDB_SEED_ENABLED": "1",
            "SOYMUTDB_SEED_SCHEMA": schema,
            "PYTHONPATH": str(API),
        }
        cmd = [
            sys.executable,
            str(CLI),
            "--source-dir",
            str(FIXTURE),
            "--create-release",
            "--version",
            version,
            "--name",
            "seed write rehearsal",
            "--assembly",
            "RehearsalAssembly",
            "--write",
            "--rehearsal",
            "--database-url",
            url,
            "--manifest-out",
            str(manifest_out),
        ]
        result = await asyncio.to_thread(
            subprocess.run, cmd, cwd=ROOT, env=env, capture_output=True, text=True, check=False
        )
        if result.returncode != 0:
            print(result.stdout)
            print(result.stderr, file=sys.stderr)
            print("seed-write-rehearsal: FAIL: --write returned", result.returncode)
            return 3
        report = json.loads(result.stdout)
        if report.get("rehearsal") is not True:
            print("seed-write-rehearsal: FAIL: manifest did not mark the rehearsal fixture")
            return 3

        async with sessions() as db:
            release = (
                await db.execute(select(Release).where(Release.version == version))
            ).scalar_one()
            release_id = int(release.id)
            if release.status != ReleaseStatus.DRAFT.value:
                print("seed-write-rehearsal: FAIL: seeded release is not a draft")
                return 3
            await db.commit()

        counts = await _counts(sessions, release_id)
        expected = {
            "chromosomes": 1,
            "genes": 1,
            "transcripts": 1,
            "exons": 2,
            "aliases": 1,
            "mutants": 1,
            "variants": 1,
            "provenance": 5,
            "release_data_sets": 1,
        }
        if counts != expected:
            print("seed-write-rehearsal: FAIL: counts", counts, "expected", expected)
            return 3

        # draft -> validated -> ready -> published -> rolled back (pointer restored)
        async with sessions() as db:
            release = await release_service.validate_release(db, release_id=release_id, actor_id=None)
            await db.commit()
            assert release.status == ReleaseStatus.VALIDATED.value
        async with sessions() as db:
            release = await release_service.mark_release_ready(
                db, release_id=release_id, actor_id=None, manifest=MANIFEST, readiness=READINESS
            )
            await db.commit()
            assert release.status == ReleaseStatus.READY.value
        async with sessions() as db:
            published = await release_service.publish_release(
                db, release_id=release_id, actor_id=None, reason="seed-write rehearsal"
            )
            await db.commit()
            assert published.status == ReleaseStatus.PUBLISHED.value
        async with sessions() as db:
            pointer = (await db.execute(select(ActiveRelease).where(ActiveRelease.id == 1))).scalar_one()
            assert pointer.release_id == release_id
        async with sessions() as db:
            restored, rolled_back = await release_service.rollback_release(
                db, release_id=release_id, actor_id=None, reason="seed-write rehearsal restore"
            )
            await db.commit()
            assert rolled_back.status == ReleaseStatus.ROLLED_BACK.value
            assert restored.version == "rehearsal-prior"

        async with sessions() as db:
            actions = set(
                (
                    await db.execute(
                        select(AuditLog.action).where(AuditLog.resource_id == str(release_id))
                    )
                ).scalars()
            )
            events = int(
                (
                    await db.execute(
                        select(func.count())
                        .select_from(OutboxEvent)
                        .where(OutboxEvent.aggregate_id == str(release_id))
                    )
                ).scalar_one()
            )
        required = {
            "seed_release_written",
            "release_validated",
            "release_ready",
            "release_published",
            "release_rolled_back",
        }
        if not required <= actions or events < 2:
            print("seed-write-rehearsal: FAIL: audit/events", sorted(actions), events)
            return 3

        print(
            "seed-write-rehearsal: PASS "
            f"draft→validated→ready→published→rolled_back/restored; counts={counts}; "
            f"audit={sorted(actions)}; outbox_events={events}; manifest={manifest_out}"
        )
        return 0
    finally:
        async with engine.begin() as conn:
            await conn.execute(DropSchema(schema, cascade=True))
        await engine.dispose()


if __name__ == "__main__":
    raise SystemExit(asyncio.run(main()))
