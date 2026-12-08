"""Publication target configuration (Phase 3).

Owns the mapping from a :class:`~app.models.publication.PublicationTarget`
to its runtime credentials.  Credentials are read from environment / secret
configuration at request time and are **never** persisted to the database or
returned by API responses — only the target identifier is stored.

Redaction rules:
  - ``redact_targets()`` returns one entry per *configured* target with only
    safe, non-secret fields (identifier, description, configured flag).
  - Anything that looks like a token/secret/password is never included.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import TypedDict

from ..core.config import get_settings
from ..models.publication import PublicationTarget


@dataclass(frozen=True)
class TargetConfig:
    identifier: str
    description: str
    is_configured: bool
    supports_rollback: bool
    #: The resolved credential bundle (never serialised by API responses).
    #: Settings are optional by design -- an unset secret is ``None``, not
    #: an empty string -- so the bundle carries that optionality honestly
    #: instead of claiming a value the environment never supplied.
    credentials: dict[str, str | None]


class RedactedTarget(TypedDict):
    """The API-safe shape of a publication target.

    The field types are stated here rather than left as ``dict[str, object]``:
    a consumer that spreads this mapping into a response model must not have
    to re-guess whether ``description`` is a string or an opaque object.
    """

    target: str
    description: str
    is_configured: bool
    supports_rollback: bool


def _github_pages_config() -> TargetConfig:
    settings = get_settings()
    token = settings.github_pages_token
    repo = settings.github_pages_repo or settings.github_repository
    artifact_template = settings.github_pages_artifact_url_template
    return TargetConfig(
        identifier=PublicationTarget.GITHUB_PAGES.value,
        description="GitHub Pages (gh-pages branch) publication target.",
        is_configured=bool(token and repo and artifact_template),
        supports_rollback=False,
        credentials={
            "token": token,
            "repository": repo,
            "api_origin": settings.github_api_origin,
            "artifact_url_template": artifact_template,
        },
    )


def _cloudflare_pages_config() -> TargetConfig:
    settings = get_settings()
    token = settings.cloudflare_pages_api_token
    project = settings.cloudflare_pages_project
    return TargetConfig(
        identifier=PublicationTarget.CLOUDFLARE_PAGES.value,
        description="Cloudflare Pages upload + promote publication target.",
        is_configured=bool(token and project and settings.cloudflare_pages_account_id),
        supports_rollback=False,
        credentials={
            "api_token": token,
            "account_id": settings.cloudflare_pages_account_id,
            "project_name": project,
        },
    )


def _local_config() -> TargetConfig:
    settings = get_settings()
    root = settings.publication_local_root
    return TargetConfig(
        identifier=PublicationTarget.LOCAL.value,
        description="Local static publication target (symlink + atomic replace).",
        is_configured=bool(root),
        supports_rollback=True,
        credentials={"root": root},
    )


_CONFIG_FACTORIES = {
    PublicationTarget.LOCAL: _local_config,
    PublicationTarget.GITHUB_PAGES: _github_pages_config,
    PublicationTarget.CLOUDFLARE_PAGES: _cloudflare_pages_config,
}


def get_target_config(target: PublicationTarget) -> TargetConfig:
    """Resolve the runtime configuration for *target*."""
    factory = _CONFIG_FACTORIES[target]
    return factory()


def list_target_configs() -> list[TargetConfig]:
    """Return every target's configuration (resolved fresh from settings)."""
    return [factory() for factory in _CONFIG_FACTORIES.values()]


def redacted_targets() -> list[RedactedTarget]:
    """Return API-safe target descriptions (no credentials)."""
    return [
        {
            "target": cfg.identifier,
            "description": cfg.description,
            "is_configured": cfg.is_configured,
            "supports_rollback": cfg.supports_rollback,
        }
        for cfg in list_target_configs()
    ]


__all__ = [
    "RedactedTarget",
    "TargetConfig",
    "get_target_config",
    "list_target_configs",
    "redacted_targets",
]
