"""Type stubs for the parts of ``dominate`` this worker uses.

``dominate`` ships no ``py.typed`` marker and no ``types-dominate`` package
exists on PyPI, so a type checker sees its classes as partially unknown: every
``dom_tag`` member access became an "attribute is unknown" error and every
``with document().head:`` block became "does not implement __enter__".

This stub declares only the surface the worker actually calls. It is not a
complete model of the library -- it is the contract this repository relies on,
so a future change to ``html_report.py`` that reaches past it fails the type
check instead of failing silently at runtime.
"""

from typing import Any

class dom_tag:
    """A DOM node. Supports the context-manager form and child insertion."""

    text: str
    attributes: dict[str, Any]

    def __init__(self, *args: Any, **kwargs: Any) -> None: ...
    def __enter__(self) -> dom_tag: ...
    def __exit__(self, *args: Any) -> None: ...
    def add(self, *args: Any) -> dom_tag: ...
    def add_raw_string(self, s: str) -> dom_tag: ...
    def remove(self, *args: Any) -> None: ...
    def render(self, indent: str = "  ", pretty: bool = True, xhtml: bool = False) -> str: ...
    def __getattr__(self, name: str) -> Any: ...

class document(dom_tag):
    """The document root: an ``html`` element carrying ``head`` and ``body``."""

    head: dom_tag
    body: dom_tag
    doctype: str

    def __init__(
        self,
        title: str | None = "Dominate",
        doctype: str = "<!DOCTYPE html>",
        *args: Any,
        **kwargs: Any,
    ) -> None: ...

class _TagFactory:
    """A tag constructor (``div()``, ``p()``, ...)."""

    def __call__(self, *args: Any, **kwargs: Any) -> dom_tag: ...

a: _TagFactory
div: _TagFactory
footer: _TagFactory
h1: _TagFactory
h2: _TagFactory
h3: _TagFactory
h4: _TagFactory
h5: _TagFactory
h6: _TagFactory
head: _TagFactory
header: _TagFactory
em: _TagFactory
main: _TagFactory
meta: _TagFactory
p: _TagFactory
script: _TagFactory
style: _TagFactory
table: _TagFactory
tbody: _TagFactory
td: _TagFactory
th: _TagFactory
thead: _TagFactory
tr: _TagFactory
title: _TagFactory

class raw:
    """Marker for text that must not be escaped."""

    def __init__(self, s: str) -> None: ...
    def __str__(self) -> str: ...
