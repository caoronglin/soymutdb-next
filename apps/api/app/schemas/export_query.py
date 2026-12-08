"""No-SQL query builder request for the unified download/export centre.

The platform already has one asynchronous export pipeline (outbox -> ``export``
queue -> object storage). The query builder does not add a second retrieval
engine: it accepts a whitelist of filters, verifies that each one maps onto a
filter the existing variant-export worker actually understands, and submits
through that same pipeline.

Filters that have no backing query capability are refused with a 422 rather
than silently ignored. A form that accepts ``go_term`` and then drops it would
let a downloader believe their artifact was narrowed by a GO annotation when
it was not — the same "fake measurement" mistake the rest of the platform
refuses.
"""

from __future__ import annotations

from pydantic import BaseModel, Field, model_validator

from .variant import VariantExportFilters

#: Filters the current variant-export pipeline can actually apply. Derived
#: from the export schema itself so the whitelist cannot drift from what
#: ``VariantExportFilters`` accepts: a name listed here that the schema does
#: not know would be refused one layer later with a confusing error, and a
#: field added to the schema would be refused here for no reason.
#:
#: ``limit`` and ``cursor`` are excluded because an export is not paginated —
#: ``VariantExportFilters`` accepts them only for query-endpoint compatibility
#: and does not apply them to an artifact.
SUPPORTED_QUERY_FILTERS: frozenset[str] = frozenset(VariantExportFilters.model_fields) - {
    "limit",
    "cursor",
}

#: Query filters with no backing capability (currently none — all 7 G09 filters are backed).
UNSUPPORTED_QUERY_FILTERS: frozenset[str] = frozenset()


class ExportQueryRequest(BaseModel):
    """A whitelisted filter set for one variant-export artifact.

    ``extra='forbid'`` is the core of the contract: an unknown key is a 422,
    not a parameter that quietly vanishes. Release/assembly are resolved by
    the server from the published release context, never trusted from the
    body as a provenance claim.
    """

    model_config = {"extra": "forbid"}

    format: str = Field(default="tsv", pattern=r"^(vcf|tsv|csv|json|bed)$")
    compress: bool = True
    filters: dict[str, object] = Field(default_factory=dict)

    @model_validator(mode="after")
    def _reject_unsupported_filters(self) -> ExportQueryRequest:
        unknown = set(self.filters) - SUPPORTED_QUERY_FILTERS
        if unknown:
            unsupported = ", ".join(sorted(UNSUPPORTED_QUERY_FILTERS))
            suffix = (
                f" Filters with no backing query capability ({unsupported}) "
                "are refused rather than silently ignored."
                if UNSUPPORTED_QUERY_FILTERS
                else " Unknown filters are refused rather than silently ignored."
            )
            raise ValueError(
                "Unsupported query filter(s): "
                + ", ".join(sorted(unknown))
                + ". Supported: "
                + ", ".join(sorted(SUPPORTED_QUERY_FILTERS))
                + "."
                + suffix
            )
        # Validate values against the real export filter schema so an invalid
        # enum or out-of-range coordinate is refused before an export record
        # and an outbox event are written.
        VariantExportFilters.model_validate(self.filters)
        return self


class ExportQueryResponse(BaseModel):
    """The durable export record the query builder submitted.

    ``applied_filters`` echoes exactly what was accepted. There is no
    "unsupported filters" echo: an unknown or unbacked filter is a 422, so a
    successful response cannot have carried one, and a field that is always
    empty would invite a client to read it as "the rest was ignored".
    """

    export_id: str
    status: str
    message: str
    format: str
    applied_filters: dict[str, object] = Field(default_factory=dict)
