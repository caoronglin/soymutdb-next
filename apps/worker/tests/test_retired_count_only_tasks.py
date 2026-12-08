"""Retired count-only import tasks must fail closed, never report success.

`ingest.import_gff3` and `ingest.import_mutant_lines` used to stream a file,
count its features and return the counts while opening no session and writing
no row.  A caller therefore saw a green import that reported tens of thousands
of genes against an empty catalogue — the same failure mode the adapter path
was built to close.

The retirement keeps the *task names* registered so a message queued before
this change reaches a handler that explains what happened, instead of failing
as an unknown task that looks like a deployment mistake.  These tests pin the
two properties that make that honest:

1. calling the task raises ``UnsupportedImportError`` and names the surviving
   writer path, and
2. the task body never touches the source file (no S3 read, no counting).
"""

from __future__ import annotations

import inspect

import pytest

from soymutdb_worker.tasks import ingest
from soymutdb_worker.tasks.data_adapters import UnsupportedImportError

RETIRED = [
    (
        ingest.import_gff3,
        "soymutdb_worker.tasks.ingest.import_gff3",
        {"release_id": "a6-test", "file_key": "annotation/genes.gff3", "assembly_id": "Wm82.a6.v1"},
    ),
    (
        ingest.import_mutant_lines,
        "soymutdb_worker.tasks.ingest.import_mutant_lines",
        {"release_id": "a6-test", "file_key": "mutants/lines.tsv"},
    ),
]


@pytest.mark.parametrize("task,name,kwargs", RETIRED, ids=[entry[1] for entry in RETIRED])
def test_retired_task_fails_closed(monkeypatch, task, name, kwargs) -> None:
    """The task raises instead of counting, and says where the writer lives."""

    def explode(*_args, **_kwargs):
        raise AssertionError(f"{name} must not read the source file any more")

    monkeypatch.setattr(ingest, "download_file", explode, raising=False)
    monkeypatch.setattr(ingest, "get_db", explode, raising=False)

    with pytest.raises(UnsupportedImportError) as excinfo:
        task.run(**kwargs)

    message = str(excinfo.value)
    assert "retired" in message, message
    assert "run_import_adapter" in message, message


@pytest.mark.parametrize("task,name,kwargs", RETIRED, ids=[entry[1] for entry in RETIRED])
def test_retired_task_name_stays_registered(task, name, kwargs) -> None:
    """The name is still registered, so in-flight messages get the explanation."""

    assert task.name == name
    assert name in ingest.celery_app.tasks


@pytest.mark.parametrize(
    "task",
    [entry[0] for entry in RETIRED],
    ids=[entry[1] for entry in RETIRED],
)
def test_retired_task_body_does_not_count_features(task) -> None:
    """No source read and no counter can creep back into the retired body."""

    source = inspect.getsource(task.run)
    for forbidden in ("stream_s3_file", "csv.reader", "csv.DictReader", "count += 1"):
        assert forbidden not in source, f"{task.name} body still contains {forbidden!r}"
