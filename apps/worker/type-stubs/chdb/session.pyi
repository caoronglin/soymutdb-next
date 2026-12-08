"""Minimal types for chdb's embedded ClickHouse session.

chdb is an optional acceptance-test dependency and is absent from the default
worker environment; this stub describes only the methods the engine port uses.
"""

from typing import Any

class Session:
    def __init__(self, path: str) -> None: ...
    def query(self, sql: str, fmt: str = "CSV", params: dict[str, Any] | None = None) -> Any: ...
