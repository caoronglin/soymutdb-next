"""Every worker module that spawns a process must bound it.

A scientific tool launched from a task inherits the worker's limits unless the
parent sets its own, so a tool that reads a larger-than-expected input could
exhaust the host instead of failing. `setrlimit` is applied between fork and
exec for exactly that reason. This gate keeps the next `subprocess` call from
arriving without it — the alternative is discovering the gap on the host that
happens to be running the job.
"""

from __future__ import annotations

import re
from pathlib import Path

WORKER_SRC = Path(__file__).resolve().parents[1] / "src" / "soymutdb_worker"

#: Marks a deliberate exception. The reason is required: an exemption with no
#: argument is indistinguishable from an oversight.
_EXEMPT_RE = re.compile(r"rlimit-exempt:\s*\S+")
_SPAWN_RE = re.compile(r"subprocess\.(?:run|Popen|call|check_output)\(")


def _spawning_modules() -> list[Path]:
    found: list[Path] = []
    for path in sorted(WORKER_SRC.rglob("*.py")):
        if "__pycache__" in path.parts:
            continue
        if _SPAWN_RE.search(path.read_text(encoding="utf-8")):
            found.append(path)
    return found


def test_every_process_spawn_is_bounded_or_explicitly_exempt() -> None:
    unbounded: list[str] = []

    for path in _spawning_modules():
        source = path.read_text(encoding="utf-8")
        if "setrlimit" in source:
            continue
        if _EXEMPT_RE.search(source):
            continue
        unbounded.append(str(path.relative_to(WORKER_SRC.parent.parent)))

    assert not unbounded, (
        "these modules spawn a process with no resource ceiling and no "
        "`# rlimit-exempt: <reason>` marker:\n  " + "\n  ".join(unbounded)
    )


def test_the_gate_actually_sees_the_scientific_launchers() -> None:
    """Guard against the gate passing because it scanned nothing."""
    names = {path.name for path in _spawning_modules()}

    assert {"blast.py", "gwas.py", "comparative.py"} <= names, names


def test_scientific_launchers_set_a_ceiling() -> None:
    for name in ("blast.py", "gwas.py", "comparative.py"):
        source = (WORKER_SRC / "tasks" / name).read_text(encoding="utf-8")
        assert "setrlimit" in source, f"{name} must bound the tool it launches"
