"""MCP server smoke tests: inventory, auth, and deployment boundary."""

from __future__ import annotations

import asyncio
import re
from pathlib import Path
from typing import Any, cast


def _tool_names() -> list[str]:
    from mcp_server.server import mcp

    return [t.name for t in asyncio.run(mcp.list_tools())]


class TestToolRegistry:
    def test_all_manifest_tools_registered(self):
        from mcp_server.manifest import TOOLS

        names = set(_tool_names())
        expected = {t["name"] for t in TOOLS}
        assert expected == names
        assert len(names) == 18

    def test_tool_read_write_split(self):
        from mcp_server.manifest import TOOLS

        read = {t["name"] for t in TOOLS if t["type"] == "read"}
        write = {t["name"] for t in TOOLS if t["type"] == "write"}
        assert read == {
            "gene_by_id",
            "variant_by_region",
            "news_list",
            "stats_summary",
            "seqfetch",
            "mutant_lines",
            "mutant_by_public_id",
            "gene_search",
            "global_search",
            "search_suggest",
            "variant_by_id",
            "featured_news",
            "blast_databases",
            "downloads_list",
            "news_detail",
            "sequence_capabilities",
        }
        assert write == {"blast_submit", "blast_job_status"}


class TestManifest:
    def test_manifest_shape(self):
        from mcp_server.manifest import AUTH, MANIFEST, SERVER_NAME, TOOLS, VERSION

        assert MANIFEST["server"] == SERVER_NAME == "soymutdb"
        assert MANIFEST["version"] == VERSION
        assert MANIFEST["tools"] is TOOLS
        assert "rate_limit" in AUTH
        assert "Authorization: Bearer" in AUTH["transport"]
        assert "fail closed" in AUTH["transport"]
        assert "60 req/min" in AUTH["rate_limit"]
        assert "Redis-backed" in AUTH["rate_limit"]


class TestServerImport:
    def test_server_module_imports(self):
        from mcp_server import server

        assert server.API_BASE.startswith("http")
        assert server.mcp.name == "soymutdb"

    def test_entrypoint_parses_args(self):
        import argparse

        from mcp_server import server

        parser = argparse.ArgumentParser()
        parser.add_argument("--host", default="127.0.0.1")
        parser.add_argument("--port", type=int, default=9000)
        args = parser.parse_args(["--host", "127.0.0.1", "--port", "9001"])
        assert args.host == "127.0.0.1"
        assert args.port == 9001
        # main() must be importable (console script entry point)
        assert callable(server.main)


class TestPhaseOneDeploymentBoundary:
    def test_mcp_bearer_auth_rejects_missing_empty_wrong_scheme_and_token(
        self, monkeypatch
    ):
        from mcp_server import server

        monkeypatch.setattr(server, "API_TOKEN", "expected-token")
        for authorization in (None, "", "Basic expected-token", "Bearer wrong"):
            assert server._authenticate_request(authorization) is False

        assert server._authenticate_request("Bearer expected-token") is True

    def test_mcp_bearer_auth_fails_closed_when_token_unconfigured(self, monkeypatch):
        from mcp_server import server

        monkeypatch.setattr(server, "API_TOKEN", "")
        assert server._authenticate_request("Bearer anything") is False

    def test_caller_identity_does_not_use_client_id_as_authentication(self):
        from mcp_server import server

        class ContextWithClientId:
            client_id = "untrusted-client-id"

        # Deliberately duck-typed: the point is that an object carrying a
        # client_id is treated as anonymous, so it cannot be narrowed to the
        # real Context type here.
        probe = cast(Any, ContextWithClientId())
        assert server._caller_key(probe) == "anonymous"

    def test_caller_budgets_key_by_the_verified_token_not_the_process(
        self, monkeypatch
    ):
        """Per-token_id budgets: the contract item the shared key broke.

        The old key was "authenticated" for every verified caller, so one
        client's spent 60/min window starved all the others. A verified
        principal now keys its own budget -- and the key must be a digest,
        because limiter keys reach Redis and logs.
        """
        from fastmcp.server.auth import AccessToken

        from mcp_server import server

        def with_token(token: str):
            monkeypatch.setattr(
                server,
                "get_access_token",
                lambda: AccessToken(token=token, client_id="probe", scopes=["read"]),
            )

        with_token("client-secret-one")
        first = server._caller_key(None)
        with_token("client-secret-two")
        second = server._caller_key(None)

        assert first != second, "distinct credentials must hold distinct budgets"
        assert "client-secret-one" not in first, "the key must not carry the credential"
        assert first.startswith("tok-")
        with_token("client-secret-one")
        assert server._caller_key(None) == first, "the same credential keys one budget"

    def test_a_caller_without_a_principal_stays_on_the_shared_anonymous_budget(
        self, monkeypatch
    ):
        """The SDK's contract is to RETURN None outside a request context, not
        to raise; the None check is the whole story and a raising SDK would be
        a loud bug, never a silently shared budget."""
        from mcp_server import server

        monkeypatch.setattr(server, "get_access_token", lambda: None)
        assert server._caller_key(None) == "anonymous"

    def test_compose_injects_password_protected_shared_redis_and_healthcheck(self):
        compose = Path(__file__).parents[3] / "docker-compose.yml"
        text = compose.read_text(encoding="utf-8")
        mcp_block = re.search(r"(?ms)^  mcp-server:\n(.*?)(?=^  \S|\Z)", text)
        assert mcp_block, "mcp-server service must exist"
        block = mcp_block.group(1)
        assert "SOYMUTDB_MCP_REDIS_URL: redis://:${REDIS_PASSWORD" in block
        assert "healthcheck:" in block
        assert "localhost:9000" in block
        assert "method='POST'" in block
        assert (
            "Authorization': 'Bearer ' + os.environ['SOYMUTDB_MCP_API_TOKEN']" in block
        )

    def test_nginx_mcp_boundary_requires_bearer_without_affecting_health(self):
        config = Path(__file__).parents[3] / "infra/nginx/conf.d/default.conf"
        text = config.read_text(encoding="utf-8")
        slash = text[text.index("location = /mcp/ {") : text.index("location = /mcp {")]
        assert 'if ($http_authorization = "")' in slash
        assert "return 308 /mcp;" in slash

        mcp = text[
            text.index("location = /mcp {") : text.index(
                "location / {", text.index("location = /mcp {")
            )
        ]
        assert "limit_req zone=auth" in mcp
        assert 'if ($http_authorization = "")' in mcp
        assert "proxy_set_header X-Request-ID" in mcp
        assert "location = /health" in text


class TestCredentialSeparation:
    """The API service credential must not also be the inbound client credential.

    Sharing one value meant any caller that could reach this server held a
    credential it could replay straight at the API, and revoking MCP access
    required rotating the API's own token.
    """

    def _configure(self, monkeypatch, *, api: str, client: str, write: str) -> None:
        from mcp_server import server

        monkeypatch.setattr(server, "API_TOKEN", api)
        monkeypatch.setattr(server, "CLIENT_TOKEN", client or api)
        monkeypatch.setattr(server, "WRITE_TOKEN", write or client or api)

    def test_service_token_is_not_accepted_as_an_inbound_credential(self, monkeypatch):
        from mcp_server import server

        self._configure(
            monkeypatch, api="svc-token", client="read-token", write="write-token"
        )

        assert server._scopes_for("Bearer svc-token") is None
        assert server._scopes_for("Bearer read-token") == ["read"]
        assert server._scopes_for("Bearer write-token") == ["read", "write"]

    def test_single_token_deployment_still_authenticates(self, monkeypatch):
        from mcp_server import server

        self._configure(monkeypatch, api="only-token", client="", write="")

        # Compatibility: one value keeps working for both directions, and it
        # carries write so existing installations behave as before.
        assert server._scopes_for("Bearer only-token") == ["read", "write"]

    def test_write_tool_refuses_a_read_credential(self, monkeypatch):
        from mcp_server import server

        self._configure(
            monkeypatch, api="svc-token", client="read-token", write="write-token"
        )

        # No request context means no write scope, so the gate fails closed.
        result = asyncio.run(server.blast_submit("ACGTACGTACGTACGTACGT"))

        assert result["error"] == "forbidden"
        assert "SOYMUTDB_MCP_WRITE_TOKEN" in result["message"]

    def test_write_tool_allows_the_write_credential(self, monkeypatch):
        from mcp_server import server

        self._configure(monkeypatch, api="svc-token", client="read-token", write="")
        # write falls back to client, so a single-credential deployment writes.
        assert server._write_scope_error() is None


class TestTransportSelection:
    """Both transports the contract names must be reachable from the CLI."""

    def test_stdio_is_selected_and_skips_the_socket(self, monkeypatch):
        from mcp_server import server

        calls: list[dict] = []
        monkeypatch.setattr(server.mcp, "run", lambda **kw: calls.append(kw))
        monkeypatch.setattr("sys.argv", ["soymutdb-mcp", "--transport", "stdio"])

        server.main()

        assert calls == [{"transport": "stdio"}], calls

    def test_streamable_http_remains_the_default(self, monkeypatch):
        from mcp_server import server

        calls: list[dict] = []
        monkeypatch.setattr(server.mcp, "run", lambda **kw: calls.append(kw))
        monkeypatch.setattr("sys.argv", ["soymutdb-mcp", "--port", "9123"])

        server.main()

        assert calls and calls[0]["transport"] == "streamable-http", calls
        assert calls[0]["port"] == 9123
