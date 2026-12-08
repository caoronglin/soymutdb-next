"""Variant facts and operational aggregates in the authoritative PostgreSQL database."""

from __future__ import annotations

import functools
import math
from collections.abc import Awaitable, Callable
from datetime import UTC, datetime, timedelta
from decimal import Decimal
from typing import Any

from sqlalchemy import (
    BigInteger,
    ColumnElement,
    bindparam,
    cast,
    func,
    literal,
    select,
    tuple_,
)
from sqlalchemy.exc import SQLAlchemyError
from sqlalchemy.ext.asyncio import AsyncSession
from sqlalchemy.sql.elements import BindParameter

from ..core.database import get_session_factory
from ..core.exceptions import ServiceUnavailableError, ValidationError
from ..models.variant_facts import analytics_events, variant_facts
from ..schemas.variant import VariantFilterParams
from .release_context import ReleaseContext
from .variant_repository import FACTS, PROJECTED_COLUMNS, VariantRepository
from .variant_visibility import variant_fact_visibility


def _guard[T](operation: Callable[..., Awaitable[T]]) -> Callable[..., Awaitable[T]]:
    @functools.wraps(operation)
    async def wrapped(*args, **kwargs):
        try:
            return await operation(*args, **kwargs)
        except (SQLAlchemyError, OSError, TimeoutError) as error:
            raise ServiceUnavailableError("Variant data is unavailable") from error

    return wrapped


def _release_id(release_key: str) -> int:
    try:
        release_id = int(release_key)
    except ValueError as exc:
        raise ValidationError("Release key must be an integer") from exc
    if release_id < 0:
        raise ValidationError("Release key must be non-negative")
    return release_id


def _integer(value: object) -> int:
    """Narrow a PostgreSQL integer/NUMERIC value without guessing."""
    if isinstance(value, bool):
        raise ServiceUnavailableError("Variant aggregate returned a boolean")
    if isinstance(value, int):
        return value
    if isinstance(value, Decimal):
        numerator, denominator = value.as_integer_ratio()
        if denominator != 1:
            raise ServiceUnavailableError("Variant aggregate returned a fractional number")
        return numerator
    raise ServiceUnavailableError("Variant aggregate returned a non-integer")


def _aggregate_scope(
    release_key: str | None,
    *,
    public_only: bool = True,
) -> tuple[list[ColumnElement[Any]], dict[str, Any]]:
    conditions = [variant_fact_visibility(variant_facts)] if public_only else []
    values: dict[str, Any] = {}
    if release_key is not None:
        conditions.append(variant_facts.c.release_id == bindparam("release_id"))
        values["release_id"] = _release_id(release_key)
    return conditions, values


def _cutoff(days: int) -> datetime:
    if not 1 <= days <= 365:
        raise ValueError("Analytics window must be between 1 and 365 days")
    return datetime.now(UTC) - timedelta(days=days)


def _finite(value: object) -> float:
    if value is None or isinstance(value, bool):
        return 0.0
    if not isinstance(value, (int, float, Decimal)):
        return 0.0
    try:
        number = float(value)
    except ValueError, OverflowError:
        return 0.0
    return number if math.isfinite(number) else 0.0


class PostgresVariantService:
    """Small transaction-scoped queries; no independently managed analytics client."""

    @_guard
    async def count_variants(
        self,
        params: VariantFilterParams,
        *,
        release_context: ReleaseContext,
    ) -> int:
        async with get_session_factory()() as db:
            return await VariantRepository(db).count(params, context=release_context)

    @_guard
    async def query_variants(
        self,
        params: VariantFilterParams,
        limit: int,
        *,
        release_context: ReleaseContext,
        cursor_key: tuple[int, int] | None = None,
        db: AsyncSession | None = None,
    ) -> list[dict[str, Any]]:
        """Read one variant page, optionally inside the caller's session.

        A caller that already owns a session (the request-scoped one) passes
        it in: the repository then reads through that session, so the request
        holds a single pooled connection instead of checking out a second
        one for the same page.
        """
        if db is not None:
            return await VariantRepository(db).list(
                params,
                context=release_context,
                limit=limit,
                cursor_key=cursor_key,
            )
        async with get_session_factory()() as session:
            return await VariantRepository(session).list(
                params,
                context=release_context,
                limit=limit,
                cursor_key=cursor_key,
            )

    async def query_variants_by_region(
        self,
        assembly: str,
        chromosome: str,
        start: int,
        end: int,
        max_results: int = 1000,
        *,
        release_context: ReleaseContext | None = None,
        db: AsyncSession | None = None,
    ) -> list[dict[str, Any]]:
        if release_context is None:
            raise ServiceUnavailableError("Release context is required")
        if not assembly:
            raise ValidationError("Assembly is required")
        params = VariantFilterParams(
            assembly=assembly,
            chromosome=chromosome,
            start=start,
            end=end,
        )
        if db is not None:
            return await self.query_variants(
                params,
                max_results,
                release_context=release_context,
                db=db,
            )
        async with get_session_factory()() as session:
            return await self.query_variants(
                params,
                max_results,
                release_context=release_context,
                db=session,
            )

    @_guard
    async def get_variant_by_id(
        self,
        variant_id: str,
        *,
        release_context: ReleaseContext,
    ) -> dict[str, Any] | None:
        try:
            identity = int(variant_id)
        except ValueError:
            return None
        if not 0 <= identity <= 18446744073709551615:
            return None
        statement = select(*(FACTS.c[name] for name in PROJECTED_COLUMNS)).where(
            FACTS.c.release_id == bindparam("release_id"),
            FACTS.c.variant_id == bindparam("variant_id"),
            variant_fact_visibility(FACTS),
        )
        async with get_session_factory()() as db:
            result = await db.execute(
                statement,
                {
                    "release_id": release_context.release_id,
                    "variant_id": identity,
                },
            )
            record = result.mappings().one_or_none()
            if record is None:
                return None
            row = dict(record)
            row["variant_id"] = _integer(row["variant_id"])
            row["release_key"] = str(row.pop("release_id"))
            return row

    @_guard
    async def get_dashboard_stats(
        self,
        release_key: str | None = None,
        *,
        public_only: bool = True,
    ) -> dict[str, Any]:
        """Return the cheap release-scoped variant counters.

        The two distinct counts (``total_genes`` / ``total_mutant_lines``) are
        deliberately **not** part of this aggregate any more: every caller
        discards them, and each one costs a full scan of ``variant_facts``
        plus a DISTINCT sort that no index supports (migration 0047). They
        stay available through :meth:`get_dashboard_distinct_counts`, which
        pays that price only when a caller explicitly asks for them.
        """
        conditions, values = _aggregate_scope(release_key, public_only=public_only)
        statement = select(
            func.count().label("total_variants"),
            func.count().filter(variant_facts.c.variant_type == "SNP").label("snp_count"),
            func.count().filter(variant_facts.c.variant_type == "INS").label("ins_count"),
            func.count().filter(variant_facts.c.variant_type == "DEL").label("del_count"),
            func.count().filter(variant_facts.c.variant_type == "MNV").label("mnv_count"),
            func.count().filter(variant_facts.c.variant_type == "SV").label("sv_count"),
        ).select_from(variant_facts)
        if conditions:
            statement = statement.where(*conditions)
        async with get_session_factory()() as db:
            row = (await db.execute(statement, values)).mappings().one()
        return {str(key): _integer(value) for key, value in row.items()}

    @_guard
    async def get_dashboard_distinct_counts(
        self,
        release_key: str | None = None,
    ) -> dict[str, int]:
        """Return the distinct gene / mutant-line counts for one release.

        This is the expensive aggregate the dashboard no longer computes
        implicitly: both numbers need a full scan of ``variant_facts`` and a
        DISTINCT sort, and no index supports either one. It is therefore an
        explicit, separately billed call — a caller that wants the numbers
        asks for them here instead of paying for them on every cache miss.

        The release scope is the same as :meth:`get_dashboard_stats`: a
        ``release_key`` restricts the counts to that release.
        """
        conditions, values = _aggregate_scope(release_key)
        gene_pairs = tuple_(
            variant_facts.c.assembly_id,
            variant_facts.c.gene_id,
        ).distinct()
        statement = select(
            func.count(gene_pairs).filter(variant_facts.c.gene_id != "").label("total_genes"),
            func.count(variant_facts.c.mutant_line_surrogate_id.distinct())
            .filter(variant_facts.c.mutant_line_surrogate_id != 0)
            .label("total_mutant_lines"),
        ).select_from(variant_facts)
        if conditions:
            statement = statement.where(*conditions)
        async with get_session_factory()() as db:
            row = (await db.execute(statement, values)).mappings().one()
        return {
            "total_genes": _integer(row["total_genes"]),
            "total_mutant_lines": _integer(row["total_mutant_lines"]),
        }

    @_guard
    async def get_variant_type_distribution(
        self,
        assembly: str | None = None,
        release_key: str | None = None,
    ) -> dict[str, int]:
        conditions, values = _aggregate_scope(release_key)
        if assembly is not None:
            conditions.append(variant_facts.c.assembly_key == bindparam("assembly"))
            values["assembly"] = assembly
        statement = (
            select(
                variant_facts.c.variant_type.label("variant_type"),
                func.count().label("count"),
            )
            .select_from(variant_facts)
            .group_by(variant_facts.c.variant_type)
        )
        if conditions:
            statement = statement.where(*conditions)
        async with get_session_factory()() as db:
            result = await db.execute(statement, values)
            return {str(kind): _integer(count) for kind, count in result}

    @_guard
    async def get_chromosome_density(
        self,
        assembly: str,
        chromosome: str,
        bin_size: int = 1_000_000,
        release_key: str | None = None,
    ) -> list[dict[str, Any]]:
        if bin_size < 1:
            raise ValueError("Density bin size must be positive")
        conditions, values = _aggregate_scope(release_key)
        conditions.extend(
            [
                variant_facts.c.assembly_key == bindparam("assembly"),
                variant_facts.c.chromosome == bindparam("chromosome"),
            ]
        )
        values.update(assembly=assembly, chromosome=chromosome, bin_size=bin_size)
        bin_parameter: BindParameter[Any] = bindparam("bin_size")
        bin_index = cast(
            func.floor((variant_facts.c.position - 1) / cast(bin_parameter, BigInteger)),
            BigInteger,
        )
        bin_start = bin_index * cast(bin_parameter, BigInteger) + 1
        statement = (
            select(bin_start.label("bin_start"), func.count().label("count"))
            .select_from(variant_facts)
            .where(*conditions)
            .group_by(bin_start)
            .order_by(bin_start)
        )
        async with get_session_factory()() as db:
            result = await db.execute(statement, values)
            return [
                {
                    "bin_start": _integer(start),
                    "bin_end": _integer(start) + bin_size - 1,
                    "count": _integer(count),
                }
                for start, count in result
            ]

    async def ping(self) -> bool:
        try:
            async with get_session_factory()() as db:
                return bool((await db.execute(select(literal(1)))).scalar_one() == 1)
        except SQLAlchemyError, OSError, TimeoutError:
            return False

    @_guard
    async def get_query_latency_percentile(
        self,
        percentile: float = 0.95,
        days: int = 30,
    ) -> float:
        if not 0 <= percentile <= 1:
            raise ValueError("Percentile must be between 0 and 1")
        async with get_session_factory()() as db:
            statement = select(
                func.percentile_cont(bindparam("percentile")).within_group(
                    analytics_events.c.duration_ms
                )
            ).where(analytics_events.c.timestamp >= bindparam("cutoff"))
            result = await db.execute(
                statement,
                {"percentile": percentile, "cutoff": _cutoff(days)},
            )
            return _finite(result.scalar_one())

    @_guard
    async def get_query_latency_series(self, days: int = 30) -> list[dict[str, Any]]:
        day = func.date(func.timezone("UTC", analytics_events.c.timestamp)).label("day")
        statement = (
            select(
                day,
                func.percentile_cont(0.50)
                .within_group(analytics_events.c.duration_ms)
                .label("p50"),
                func.percentile_cont(0.95)
                .within_group(analytics_events.c.duration_ms)
                .label("p95"),
                func.percentile_cont(0.99)
                .within_group(analytics_events.c.duration_ms)
                .label("p99"),
            )
            .where(analytics_events.c.timestamp >= bindparam("cutoff"))
            .group_by(day)
            .order_by(day)
        )
        async with get_session_factory()() as db:
            result = await db.execute(statement, {"cutoff": _cutoff(days)})
            return [
                {
                    "date": str(day_value),
                    "p50": _finite(p50),
                    "p95": _finite(p95),
                    "p99": _finite(p99),
                }
                for day_value, p50, p95, p99 in result
            ]
