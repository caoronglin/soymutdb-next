"""MCP argument handling must fail closed, never truncate or crash.

Three properties the contract names for this server:

* a request over the API's batch limit is refused, not silently trimmed;
* a non-numeric argument comes back in the documented error envelope instead of
  escaping as a transport failure;
* a path-like argument cannot be used to walk out of the intended namespace.
"""

from __future__ import annotations

from typing import Any, cast

import pytest

from mcp_server import server


@pytest.mark.asyncio
async def test_an_oversized_gene_list_is_refused_not_truncated(monkeypatch):
    """The API refuses more than 200 IDs; this layer must not pre-empt that.

    Truncating with genes[:200] handed back a partial answer as if it were the
    whole answer, and defeated the API's own refusal -- the API never saw the
    oversized list, so the caller was told nothing.
    """
    sent: list[dict] = []

    async def handler(method, url, *, params=None, json=None, headers=None, **kwargs):
        sent.append(kwargs.get("payload") or json)
        return {"status_code": 200, "json_data": {"format": "fasta", "sequence": "ACGT"}}

    monkeypatch.setattr(server, "_api_request", handler)

    genes = [f"G{i}" for i in range(201)]
    result = await server.seqfetch(genes=genes, assembly="GmWm82.a2.v1")

    assert result["error"] == "validation"
    assert result["details"]["limit"] == 200
    assert result["details"]["given"] == 201
    # Nothing was sent: the refusal happens before the request.
    assert sent == []


@pytest.mark.asyncio
async def test_a_gene_list_at_the_limit_is_forwarded(monkeypatch):
    sent: list[dict] = []

    async def handler(method, url, *, params=None, json=None, headers=None, **kwargs):
        sent.append(kwargs.get("payload") or json)
        return {"status_code": 200, "json_data": {"format": "fasta", "sequence": "ACGT"}}

    monkeypatch.setattr(server, "_api_request", handler)

    genes = [f"G{i}" for i in range(200)]
    result = await server.seqfetch(genes=genes, assembly="GmWm82.a2.v1")

    assert "error" not in result
    assert sent and len(sent[0]["genes"]) == 200


@pytest.mark.asyncio
async def test_a_non_numeric_page_is_refused_in_the_error_envelope(monkeypatch):
    async def handler(method, url, *, params=None, json=None, headers=None, **kwargs):  # pragma: no cover
        raise AssertionError("an invalid argument must not reach the API")

    monkeypatch.setattr(server, "_api_request", handler)

    result = await server.news_list(page=cast(Any, "not-a-number"))

    assert result["error"] == "validation"
    assert result["details"]["field"] == "page"


@pytest.mark.asyncio
async def test_a_non_numeric_max_results_is_refused(monkeypatch):
    async def handler(method, url, *, params=None, json=None, headers=None, **kwargs):  # pragma: no cover
        raise AssertionError("an invalid argument must not reach the API")

    monkeypatch.setattr(server, "_api_request", handler)

    result = await server.variant_by_region(
        "GmWm82.a2.v1", "chr1", 1, 100, max_results=cast(Any, "many")
    )

    assert result["error"] == "validation"
    assert result["details"]["field"] == "max_results"


@pytest.mark.asyncio
async def test_a_path_like_gene_id_cannot_escape_the_namespace(monkeypatch):
    """A gene id is an accession, not a path.

    The value goes into the request path, so a traversal sequence has to be
    refused rather than forwarded: the API would resolve it against its own
    routing, and the caller has no business naming a file.
    """
    sent: list[str] = []

    async def handler(method, url, *, params=None, json=None, headers=None, **kwargs):
        sent.append(url)
        return {"status_code": 200, "json_data": {"gene_id": "x"}}

    monkeypatch.setattr(server, "_api_request", handler)

    for hostile in ("../../etc/passwd", "..%2F..%2Fsecret", "a/../../b"):
        result = await server.gene_by_id(hostile)
        assert result["error"] == "validation", (hostile, result)
    assert sent == []
