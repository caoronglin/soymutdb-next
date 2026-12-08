"""Minimal types for the optional legacy ClickHouse driver.

The driver is absent from the native Python 3.15 API image by design; this
stub only describes the surface exercised by the retired migration lane.
"""

from typing import Any

class AsyncClient:
    async def insert(
        self,
        table: str,
        data: list[tuple[Any, ...]],
        column_names: list[str] | None = None,
    ) -> None: ...
    async def query(self, query: str, parameters: dict[str, Any] | None = None) -> Any: ...
