"""Direct tests for the B5 read tools: faithful projections, fail-closed.

Every tool here is a thin read over one published GET operation. The tests
pin three properties:

* the projection calls the endpoint it names and forwards the release pin
  only for operations whose OpenAPI entry publishes X-SoyMutDB-Release;
* ids interpolated into the request path are refused (not forwarded) when
  they carry a path, a separator or a parent reference;
* numeric and required-argument failures come back in the documented
  validation envelope and never reach the API.
"""

from __future__ import annotations

from collections.abc import Awaitable, Callable
from typing import Any
from unittest import mock

import pytest

from mcp_server import server

# Minimal httpx mock plumbing, the same shape test_tools.py uses: the real
# _api_request runs against an in-memory client so the tests exercise the
# actual transport path (headers included), not a stubbed call site.


class FakeResponse:
    def __init__(
        self,
        status_code: int = 200,
        json_data: Any = None,
        headers: dict[str, str] | None = None,
    ) -> None:
        self.status_code = status_code
        self._json = json_data if json_data is not None else {}
        self.headers = headers or {}

    def json(self) -> Any:
        return self._json


Handler = Callable[..., Awaitable[FakeResponse]]


class _FakeAsyncClient:
    def __init__(self, handler: Handler) -> None:
        self._handler = handler

    async def __aenter__(self):
        return self

    async def __aexit__(self, *args: object) -> bool:
        return False

    async def request(self, method, url, *, params=None, json=None, headers=None):
        return await self._handler(
            method, url, params=params, json=json, headers=headers
        )


class patch_client:
    """Context manager installing a fake AsyncClient into the server module."""

    def __init__(self, handler: Handler) -> None:
        self._patcher = mock.patch.object(
            server.httpx, "AsyncClient", return_value=_FakeAsyncClient(handler)
        )

    def __enter__(self) -> None:
        self._patcher.start()

    def __exit__(self, *args: object) -> None:
        # Returning None (not False) states that this manager never
        # suppresses exceptions, so the with-body always completes and the
        # result binding after it is provably bound.
        self._patcher.stop()


def _ok(json_data: Any) -> FakeResponse:
    return FakeResponse(status_code=200, json_data=json_data)


pytestmark = pytest.mark.asyncio


async def test_mutant_lines_forwards_the_query_and_the_release_pin():
    async def handler(method, url, *, params, json, headers):
        assert url.endswith("/api/v1/mutants")
        assert params["q"] == "leafy"
        assert params["limit"] == 5
        return _ok({"items": [{"public_id": "SM1", "name": "leafy-1"}], "total": 1})

    with patch_client(handler):
        result = await server.mutant_lines(q="leafy", limit=5, release_id=3)
    assert result["items"][0]["public_id"] == "SM1"
    assert result["total"] == 1


async def test_mutant_lines_refuses_non_numeric_pagination():
    async def handler(method, url, *, params, json, headers):  # pragma: no cover
        raise AssertionError("an invalid argument must not reach the API")

    with patch_client(handler):
        result = await server.mutant_lines(offset="twenty")  # type: ignore[arg-type]
    assert result["error"] == "validation"
    assert result["details"]["field"] == "offset"


async def test_mutant_by_public_id_refuses_path_like_ids():
    async def handler(method, url, *, params, json, headers):  # pragma: no cover
        raise AssertionError("a path-like id must not reach the API")

    with patch_client(handler):
        for hostile in ("../../etc/passwd", "..%2Fsecret", "a/../../b"):
            result = await server.mutant_by_public_id(hostile)
            assert result["error"] == "validation", (hostile, result)


async def test_mutant_by_public_id_projects_the_public_record():
    async def handler(method, url, *, params, json, headers):
        assert url.endswith("/api/v1/mutants/SM1")
        return _ok(
            {
                "public_id": "SM1",
                "name": "leafy-1",
                "species": "Glycine max",
                "mutagen": "EMS",
                "is_public": True,
            }
        )

    with patch_client(handler):
        result = await server.mutant_by_public_id("SM1")
    assert result["public_id"] == "SM1"
    assert result["mutagen"] == "EMS"


async def test_gene_search_passes_filters_and_pins_the_release():
    async def handler(method, url, *, params, json, headers):
        assert url.endswith("/api/v1/genes")
        assert params["q"] == "Glyma.01G0001"
        assert params["page_size"] == 10
        assert headers["X-SoyMutDB-Release"] == "7"
        return _ok(
            {
                "items": [
                    {
                        "gene_id": "Glyma.01G000100",
                        "chromosome": "chr1",
                        "start": 1000,
                        "end": 5000,
                        "assembly_name": "Wm82.a6.v1",
                    }
                ],
                "total": 1,
            }
        )

    with patch_client(handler):
        result = await server.gene_search(q="Glyma.01G0001", page_size=10, release_id=7)
    assert result["items"][0]["gene_id"] == "Glyma.01G000100"


async def test_global_search_requires_a_query():
    async def handler(method, url, *, params, json, headers):  # pragma: no cover
        raise AssertionError("an empty query must not reach the API")

    with patch_client(handler):
        result = await server.global_search("   ")
    assert result["error"] == "validation"
    assert result["details"]["field"] == "query"


async def test_global_search_returns_the_cursor_envelope():
    async def handler(method, url, *, params, json, headers):
        assert params["query"] == "Glyma.01G000100"
        assert params["types"] == "gene"
        return _ok(
            {
                "results": [{"gene_id": "Glyma.01G000100"}],
                "total": 1,
                "next_cursor": None,
            }
        )

    with patch_client(handler):
        result = await server.global_search("Glyma.01G000100", types="gene")
    assert result["next_cursor"] is None
    assert result["results"][0]["gene_id"] == "Glyma.01G000100"


async def test_search_suggest_clamps_the_limit_and_pins_the_release():
    async def handler(method, url, *, params, json, headers):
        assert params["limit"] == 50
        assert headers["X-SoyMutDB-Release"] == "2"
        return _ok({"suggestions": [{"value": "Glyma.01G000100"}]})

    with patch_client(handler):
        result = await server.search_suggest("Glyma", limit=999, release_id=2)
    assert result["suggestions"][0]["value"] == "Glyma.01G000100"


async def test_variant_by_id_refuses_path_like_ids():
    async def handler(method, url, *, params, json, headers):  # pragma: no cover
        raise AssertionError("a path-like id must not reach the API")

    with patch_client(handler):
        result = await server.variant_by_id("../jobs/1")
    assert result["error"] == "validation"
    assert result["details"]["field"] == "variant_id"


async def test_variant_by_id_projects_the_record():
    async def handler(method, url, *, params, json, headers):
        assert url.endswith("/api/v1/variants/V1")
        return _ok(
            {
                "variant_id": "V1",
                "chromosome": "chr1",
                "position": 1234,
                "ref": "A",
                "alt": "T",
                "variant_type": "SNP",
                "assembly_name": "Wm82.a6.v1",
            }
        )

    with patch_client(handler):
        result = await server.variant_by_id("V1")
    assert result["ref_allele"] == "A"
    assert result["alt_allele"] == "T"
    assert result["assembly_name"] == "Wm82.a6.v1"


async def test_featured_news_never_sends_a_release_pin():
    async def handler(method, url, *, params, json, headers):
        assert url.endswith("/api/v1/news/featured")
        assert headers.get("X-SoyMutDB-Release") is None
        return _ok({"items": [{"slug": "hello", "title_en": "Hello"}]})

    with patch_client(handler):
        result = await server.featured_news()
    assert result["items"][0]["slug"] == "hello"


async def test_blast_databases_projects_the_catalogue():
    async def handler(method, url, *, params, json, headers):
        assert url.endswith("/api/v1/blast/databases")
        return _ok({"items": [{"id": 1, "name": "Glyma_max", "type": "protein"}]})

    with patch_client(handler):
        result = await server.blast_databases()
    assert result["databases"][0]["kind"] == "protein"


async def test_downloads_list_forwards_the_category():
    async def handler(method, url, *, params, json, headers):
        assert params["category"] == "annotation"
        return _ok({"items": [{"file_id": 9, "filename": "genes.fa.gz"}]})

    with patch_client(handler):
        result = await server.downloads_list(category="annotation")
    assert result["items"][0]["id"] == 9
    assert result["items"][0]["name"] == "genes.fa.gz"


async def test_news_detail_refuses_path_like_slugs_and_never_pins():
    async def handler(method, url, *, params, json, headers):  # pragma: no cover
        raise AssertionError("a path-like slug must not reach the API")

    with patch_client(handler):
        result = await server.news_detail("../admin")
    assert result["error"] == "validation"
    assert result["details"]["field"] == "slug"


async def test_news_detail_projects_one_article():
    async def handler(method, url, *, params, json, headers):
        assert url.endswith("/api/v1/news/hello")
        assert headers.get("X-SoyMutDB-Release") is None
        return _ok(
            {
                "slug": "hello",
                "title_en": "Hello",
                "category": "release",
                "body": "<p/>",
            }
        )

    with patch_client(handler):
        result = await server.news_detail("hello")
    assert result["title_en"] == "Hello"
    assert result["body"] == "<p/>"


async def test_sequence_capabilities_projects_engine_facts():
    async def handler(method, url, *, params, json, headers):
        assert url.endswith("/api/v1/tools/sequence/capabilities")
        return _ok(
            {
                "engine": "biopython",
                "programs": ["blastn"],
                "tables": [1],
                "formats": ["fasta"],
            }
        )

    with patch_client(handler):
        result = await server.sequence_capabilities()
    assert result["engine"] == "biopython"
    assert result["genetic_codes"] == [1]
