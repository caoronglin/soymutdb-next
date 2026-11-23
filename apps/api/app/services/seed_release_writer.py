"""PostgreSQL writer for the controlled route-B seed loader.

This module is the write half that the old ``--write`` path left fail-closed.
It writes only into PostgreSQL, the platform's authoritative store; ClickHouse
is a historical migration source and is deliberately not touched.

The fixture/source provenance is never invented: every file is hashed, and each
hash is recorded in ``data_sets.source_objects`` and ``provenance``. The caller
still has to supply authoritative sources; a synthetic rehearsal fixture is
allowed only through the explicit ``--rehearsal`` path in the CLI and is labelled
as such in the manifest.
"""

from __future__ import annotations

from pathlib import Path
from typing import Any

from sqlalchemy import insert, select
from sqlalchemy.ext.asyncio import AsyncSession

from ..models.analysis_job import AnalysisJob  # noqa: F401 - keeps metadata complete
from ..models.auth import AuditLog
from ..models.content import Release, ReleaseStatus
from ..models.data_publishing import DataSet, ImportStatus, Provenance, ReleaseDataSet
from ..models.genomic import Assembly, Chromosome, Exon, Gene, GeneAlias, Transcript
from ..models.variant import MutantLine
from ..models.variant_facts import variant_facts


class SeedWriteError(RuntimeError):
    """A source or target invariant prevented a seed write."""


async def _release(db: AsyncSession, release_id: int | None, *, version: str, name: str) -> Release:
    if release_id is not None:
        release = (
            await db.execute(select(Release).where(Release.id == release_id))
        ).scalar_one_or_none()
        if release is None:
            raise SeedWriteError(f"release {release_id} does not exist")
    else:
        existing = (
            await db.execute(select(Release).where(Release.version == version))
        ).scalar_one_or_none()
        if existing is not None:
            raise SeedWriteError(f"release version {version} already exists")
        release = Release(version=version, name=name, status=ReleaseStatus.DRAFT.value)
        db.add(release)
        await db.flush()
    if release.status != ReleaseStatus.DRAFT.value:
        raise SeedWriteError("seed writes require a draft release")
    return release


def _fai_rows(path: Path) -> dict[str, tuple[int, int, int, int]]:
    rows: dict[str, tuple[int, int, int, int]] = {}
    for raw in path.read_text(encoding="utf-8").splitlines():
        cols = raw.split("\t")
        if len(cols) < 5:
            raise SeedWriteError(f"malformed .fai line in {path}")
        rows[cols[0]] = (int(cols[1]), int(cols[2]), int(cols[3]), int(cols[4]))
    if not rows:
        raise SeedWriteError(f"empty .fai file {path}")
    return rows


async def write_reference_fai(
    db: AsyncSession,
    *,
    fai_path: Path,
    assembly_id: int,
    release_id: int,
) -> dict[str, int]:
    """Bind a reference index to the assembly and its chromosomes.

    ``.fai`` lengths are measured facts from the source file, not derived from
    any identifier. A chromosome absent from the index is a source mismatch and
    fails closed rather than being written with a guessed length.
    """
    rows = _fai_rows(fai_path)
    assembly = (
        await db.execute(select(Assembly).where(Assembly.id == assembly_id))
    ).scalar_one_or_none()
    if assembly is None:
        raise SeedWriteError(f"assembly {assembly_id} does not exist")
    assembly.fai_url = str(fai_path)
    assembly.release_id = release_id
    present = {
        row[0]
        for row in (
            await db.execute(
                select(Chromosome.name).where(Chromosome.assembly_id == assembly_id)
            )
        ).all()
    }
    missing = sorted(set(rows) - present)
    if missing:
        raise SeedWriteError(f"chromosomes missing from FASTA for .fai: {missing[:5]}")
    for chrom in (
        await db.execute(
            select(Chromosome).where(Chromosome.assembly_id == assembly_id)
        )
    ).scalars():
        length, offset, line_bases, line_width = rows[chrom.name]
        if chrom.length != length:
            raise SeedWriteError(
                f" chromosome {chrom.name}: FASTA length {chrom.length} != .fai {length}"
            )
        chrom.length = length
    return {"fai_chromosomes": len(rows), "fai_bases": sum(r[0] for r in rows.values())}


async def write_gff3_annotation(
    db: AsyncSession,
    *,
    parsed_gff: dict[str, list[dict[str, Any]]],
    assembly_id: int,
    release_id: int,
) -> dict[str, int]:
    """Write gene/transcript/exon/alias rows from already-parsed GFF3.

    Gene accessions are assembly-scoped; the persistence key is a surrogate,
    never the public identity. Transcripts and aliases reference that key.
    """
    chromosome_ids = {
        row[0]: row[1]
        for row in (
            await db.execute(
                select(Chromosome.name, Chromosome.id).where(
                    Chromosome.assembly_id == assembly_id
                )
            )
        ).all()
    }
    gene_ids: dict[str, int] = {}
    for gene in parsed_gff["genes"]:
        chrom_id = chromosome_ids.get(gene["chromosome"])
        if chrom_id is None:
            raise SeedWriteError(f"GFF3 gene on unknown chromosome {gene['chromosome']}")
        row = Gene(
            accession=gene["id"],
            assembly_id=assembly_id,
            chromosome_id=chrom_id,
            name=gene["name"],
            biotype=gene["biotype"],
            start=gene["start"],
            end=gene["end"],
            strand=gene["strand"],
            description=gene["description"] or None,
            attributes=gene["attributes"],
        )
        db.add(row)
        await db.flush()
        gene_ids[gene["id"]] = int(row.gene_pk)

    for transcript in parsed_gff["transcripts"]:
        gene_pk = gene_ids.get(transcript["gene_id"])
        if gene_pk is None:
            raise SeedWriteError(f"GFF3 transcript references unknown gene {transcript['gene_id']}")
        db.add(
            Transcript(
                id=transcript["id"],
                gene_id=gene_pk,
                name=transcript["name"],
                biotype=transcript["biotype"],
                start=transcript["start"],
                end=transcript["end"],
                strand=transcript["strand"],
                is_canonical=bool(transcript["is_canonical"]),
            )
        )
        await db.flush()
        for order, exon in enumerate(
            e for e in parsed_gff["exons"] if e["transcript_id"] == transcript["id"]
        ):
            db.add(
                Exon(
                    transcript_id=transcript["id"],
                    start=exon["start"],
                    end=exon["end"],
                    order=order,
                )
            )
    for alias in parsed_gff["aliases"]:
        gene_pk = gene_ids.get(alias["gene_id"])
        if gene_pk is None:
            continue
        db.add(GeneAlias(gene_id=gene_pk, alias=alias["alias"], source=alias["source"]))
    await db.flush()
    return {
        "genes": len(gene_ids),
        "transcripts": len(parsed_gff["transcripts"]),
        "exons": len(parsed_gff["exons"]),
        "aliases": len(parsed_gff["aliases"]),
    }


async def write_release_bundle(
    db: AsyncSession,
    *,
    source_dir: Path,
    assembly_meta: dict[str, Any],
    chromosomes: list[dict[str, Any]],
    parsed_gff: dict[str, list[dict[str, Any]]],
    variants: list[dict[str, Any]],
    mutants: list[dict[str, Any]],
    file_hashes: dict[str, str],
    release_id: int | None,
    version: str,
    name: str,
    tool: str,
    tool_version: str,
    rehearsal: bool,
) -> dict[str, Any]:
    """Write one complete release bundle in the caller's transaction."""
    release = await _release(db, release_id, version=version, name=name)
    if (
        await db.execute(
            select(DataSet.id).where(DataSet.release_id == release.id)
        )
    ).first():
        raise SeedWriteError("release already has data sets; refusing a second seed write")

    assembly_name = assembly_meta["name"]
    if (
        await db.execute(select(Assembly.id).where(Assembly.name == assembly_name))
    ).first():
        raise SeedWriteError(f"assembly {assembly_name!r} already exists")
    assembly = Assembly(
        name=assembly_name,
        version=assembly_meta["version"],
        species=assembly_meta.get("species") or "Glycine max",
        description=assembly_meta.get("description"),
        fasta_url=str(source_dir / "genome.fa"),
        fai_url=str(source_dir / "genome.fa.fai"),
        is_default=False,
        release_id=release.id,
    )
    db.add(assembly)
    await db.flush()

    for chrom in chromosomes:
        db.add(
            Chromosome(
                assembly_id=assembly.id,
                name=chrom["name"],
                length=chrom["length"],
                order=chrom["order"],
            )
        )
    await db.flush()
    fai_counts = await write_reference_fai(
        db,
        fai_path=source_dir / "genome.fa.fai",
        assembly_id=assembly.id,
        release_id=release.id,
    )
    gff_counts = await write_gff3_annotation(
        db,
        parsed_gff=parsed_gff,
        assembly_id=assembly.id,
        release_id=release.id,
    )

    for line in mutants:
        public_id = (line.get("public_id") or "").strip()
        if not public_id:
            raise SeedWriteError("mutant line without public_id; publication requires one")
        values = {
            k: v for k, v in line.items() if k not in {"public_id", "release_id"}
        }
        db.add(
            MutantLine(
                public_id=public_id,
                release_id=release.id,
                **values,
            )
        )

    if variants:
        rows: list[dict[str, Any]] = []
        for row in variants:
            rows.append(
                {
                    "release_id": release.id,
                    "assembly_id": assembly.id,
                    "variant_id": int(row["variant_id"]),
                    "assembly_key": row["assembly_key"],
                    "chromosome": row["chromosome"],
                    "position": row["position"],
                    "ref_allele": row["ref_allele"],
                    "alt_allele": row["alt_allele"],
                    "variant_type": row["variant_type"],
                    "variant_subtype": row.get("variant_subtype") or "",
                    "length": row["length"],
                    "gene_id": row.get("gene_id") or "",
                    "gene_symbol": row.get("gene_symbol") or "",
                    "gene_surrogate_id": row.get("gene_surrogate_id") or 0,
                    "mutant_line_surrogate_id": row.get("mutant_line_surrogate_id") or 0,
                    "mutant_line_name": row.get("mutant_line_name") or "",
                    "consequence": row.get("consequence") or "",
                    "consequence_id": row.get("consequence_id") or 0,
                    "impact": row.get("impact") or "",
                    "rs_id": row.get("rs_id") or "",
                    "quality_score": row.get("quality_score") or 0.0,
                    "filter_status": row.get("filter_status") or "PASS",
                    "read_depth": row.get("read_depth") or 0,
                    "allele_frequency": row.get("allele_frequency") or 0.0,
                    "hgvs_c": row.get("hgvs_c") or "",
                    "hgvs_p": row.get("hgvs_p") or "",
                    "zygosity": row.get("zygosity") or "unknown",
                }
            )
        await db.execute(insert(variant_facts), rows)

    manifest = {
        "version": version,
        "name": name,
        "assembly": assembly_name,
        "species": assembly.species,
        "tool": tool,
        "tool_version": tool_version,
        "rehearsal": bool(rehearsal),
        "provenance": {
            "source_dir": str(source_dir),
            "files": file_hashes,
        },
        "counts": {
            **fai_counts,
            **gff_counts,
            "variants": len(variants),
            "mutants": len(mutants),
        },
    }
    dataset = DataSet(
        type="genome",
        release_id=release.id,
        source_objects=[
            {"object_key": name, "sha256": digest, "etag": f'"{digest}"'}
            for name, digest in sorted(file_hashes.items())
        ],
        status=ImportStatus.READY.value,
        validation_evidence=manifest["counts"],
        manifest=manifest,
    )
    db.add(dataset)
    await db.flush()
    db.add(ReleaseDataSet(release_id=release.id, data_set_id=dataset.id))
    for object_key, digest in sorted(file_hashes.items()):
        db.add(
            Provenance(
                data_set_id=dataset.id,
                object_key=object_key,
                checksum_sha256=digest,
                source=str(source_dir / object_key),
                tool=tool,
                tool_version=tool_version,
            )
        )
    release.assembly = assembly_name
    release.variant_count = len(variants)
    release.gene_count = gff_counts["genes"]
    release.mutant_line_count = len(mutants)
    release.manifest = manifest
    db.add(
        AuditLog(
            user_id=None,
            action="seed_release_written",
            resource_type="release",
            resource_id=str(release.id),
            new_value={"rehearsal": rehearsal, "counts": manifest["counts"]},
        )
    )
    await db.flush()
    return {"release_id": release.id, "assembly_id": assembly.id, **manifest}
