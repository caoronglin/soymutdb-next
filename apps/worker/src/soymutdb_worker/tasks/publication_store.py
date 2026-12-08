"""Narrow publication state and live-pointer store (worker side).

The worker never imports API ORM models. All transitions use guarded
SQLAlchemy Core updates, while the target lease row serializes final remote
promotion and rollback. Staging/verification happen outside the lease; the
final adapter pointer change deliberately happens inside it so a rollback and
a newer publication cannot cross remote-pointer operations.
"""

from __future__ import annotations

import uuid
from collections.abc import Callable
from datetime import UTC, datetime
from typing import Any

from sqlalchemy import insert, select, update
from sqlalchemy.orm import Session

from soymutdb_worker.tables import (
    audit_logs,
    publication_target_leases,
    static_publications,
)
from soymutdb_worker.utils.db import get_db

_STATUS = {
    "requested",
    "building",
    "validating",
    "deploying",
    "published",
    "failed",
    "rolled_back",
    "superseded",
}

_TRANSITIONS: dict[str, set[str]] = {
    "requested": {"building", "failed"},
    "building": {"validating", "failed"},
    "validating": {"deploying", "failed"},
    "deploying": {"published", "failed", "superseded"},
    "published": {"rolled_back"},
    "failed": set(),
    "rolled_back": set(),
    "superseded": set(),
}

RestoreRemote = Callable[[str, str | None], str]


def _utcnow_iso() -> str:
    return datetime.now(UTC).isoformat()


def _actor_uuid(value: object) -> uuid.UUID | None:
    if value is None:
        return None
    try:
        return uuid.UUID(str(value))
    except ValueError:
        return None


def _evidence(value: object) -> dict[str, Any]:
    return dict(value) if isinstance(value, dict) else {}


def _audit(
    session: Session,
    *,
    actor_id: object,
    action: str,
    publication_id: int,
    old_value: dict[str, Any] | None,
    new_value: dict[str, Any],
) -> None:
    session.execute(
        insert(audit_logs).values(
            user_id=_actor_uuid(actor_id),
            action=action,
            resource_type="static_publication",
            resource_id=str(publication_id),
            old_value=old_value,
            new_value=new_value,
        )
    )


class PublicationStateStore:
    """Guarded transitions plus per-target live-pointer operations."""

    def _current(self, session: Session, publication_id: int) -> str | None:
        row = session.execute(
            select(static_publications.c.status).where(static_publications.c.id == publication_id)
        ).first()
        return row[0] if row else None

    def _publication(self, session: Session, publication_id: int, *, lock: bool = False):
        stmt = select(static_publications).where(static_publications.c.id == publication_id)
        if lock:
            stmt = stmt.with_for_update()
        return session.execute(stmt).mappings().first()

    def _lease(self, session: Session, target: str, *, lock: bool = False):
        stmt = select(publication_target_leases).where(publication_target_leases.c.target == target)
        if lock:
            stmt = stmt.with_for_update()
        return session.execute(stmt).mappings().first()

    def _locked_publication(self, session: Session, publication_id: int):
        """Lock in the canonical order: target lease, then publication."""
        target_row = session.execute(
            select(static_publications.c.target).where(static_publications.c.id == publication_id)
        ).first()
        if target_row is None:
            return None, None, None
        lease = self._lease(session, target_row[0], lock=True)
        publication = self._publication(session, publication_id, lock=True)
        return publication, lease, target_row[0]

    def transition(
        self,
        publication_id: int,
        to_status: str,
        **fields: Any,
    ) -> bool:
        if to_status not in _STATUS:
            return False
        with get_db() as session:
            current = self._current(session, publication_id)
            if current is None or to_status not in _TRANSITIONS.get(current, set()):
                return False
            values: dict[str, Any] = {"status": to_status}
            field_names = (
                "manifest_digest",
                "artifact_url",
                "remote_id",
                "evidence",
                "error_message",
                "superseded_by_publication_id",
            )
            for key in field_names:
                if key in fields and fields[key] is not None:
                    values[key] = fields[key]
            result = session.execute(
                update(static_publications)
                .where(
                    static_publications.c.id == publication_id,
                    static_publications.c.status == current,
                )
                .values(**values)
            )
            return bool(getattr(result, "rowcount", 0))

    def should_promote(self, publication_id: int) -> bool:
        """True only when a lease explicitly identifies this as latest."""
        with get_db() as session:
            row = session.execute(
                select(
                    static_publications.c.publication_id,
                    publication_target_leases.c.latest_publication_id,
                )
                .select_from(
                    static_publications.outerjoin(
                        publication_target_leases,
                        publication_target_leases.c.target == static_publications.c.target,
                    )
                )
                .where(static_publications.c.id == publication_id)
            ).first()
            if row is None:
                return False
            pub_id, latest = row
            return latest is not None and pub_id == latest

    def mark_superseded(self, publication_id: int, by_publication_id: int) -> bool:
        with get_db() as session:
            current = self._current(session, publication_id)
            if current in (None, "superseded", "failed", "rolled_back"):
                return False
            result = session.execute(
                update(static_publications)
                .where(
                    static_publications.c.id == publication_id,
                    static_publications.c.status == current,
                )
                .values(status="superseded", superseded_by_publication_id=by_publication_id)
            )
            return bool(getattr(result, "rowcount", 0))

    def promote(
        self,
        publication_id: int,
        promote_remote: Callable[[], str],
        evidence: dict | None = None,
    ) -> bool:
        """Run the final adapter promotion under the target lease.

        A redelivery whose live pointer already names this row is a no-op. A
        stale request is rejected before the adapter is called.
        """
        with get_db() as session:
            pub, lease, _target = self._locked_publication(session, publication_id)
            if pub is None or lease is None:
                return False
            if lease["latest_publication_id"] != pub["publication_id"]:
                return False
            if pub["status"] == "published":
                return bool(lease["current_publication_id"] == publication_id)
            if pub["status"] != "deploying":
                return False

            remote_id = promote_remote()
            if not isinstance(remote_id, str) or not remote_id.strip():
                raise RuntimeError("publication adapter returned an empty remote id")
            previous_id = lease["current_publication_id"]
            values: dict[str, Any] = {
                "status": "published",
                "remote_id": remote_id,
                "previous_publication_id": (previous_id if previous_id != publication_id else None),
            }
            if evidence is not None:
                values["evidence"] = evidence
            session.execute(
                update(static_publications)
                .where(
                    static_publications.c.id == publication_id,
                    static_publications.c.status == "deploying",
                )
                .values(**values)
            )
            session.execute(
                update(publication_target_leases)
                .where(publication_target_leases.c.target == pub["target"])
                .values(current_publication_id=publication_id)
            )
            _audit(
                session,
                actor_id=pub["requested_by"],
                action="static_publication_published",
                publication_id=publication_id,
                old_value={"current_publication_id": previous_id},
                new_value={
                    "current_publication_id": publication_id,
                    "remote_id": remote_id,
                },
            )
            return True

    def record_published(
        self, publication_id: int, *, remote_id: str, evidence: dict | None = None
    ) -> bool:
        """Compatibility wrapper for callers that already promoted remotely."""
        return self.promote(publication_id, lambda: remote_id, evidence)

    def rollback(
        self,
        *,
        publication_id: int,
        previous_publication_id: int,
        rollback_id: str,
        restore_remote: RestoreRemote,
    ) -> str:
        """Restore the previous live deployment and move the pointer atomically.

        Returns ``rolled_back``, ``already`` for a completed redelivery, or
        ``stale`` when the command no longer names the live/latest publication.
        Adapter exceptions propagate after the transaction rolls back; the
        caller then records a failed attempt without moving the pointer.
        """
        with get_db() as session:
            pub, lease, _target = self._locked_publication(session, publication_id)
            if pub is None or lease is None:
                return "stale"
            evidence = _evidence(pub["evidence"])
            pending = evidence.get("rollback")
            if (
                pub["status"] == "rolled_back"
                and isinstance(pending, dict)
                and pending.get("id") == rollback_id
                and pending.get("status") == "succeeded"
            ):
                return "already"
            if pub["status"] != "published":
                return "stale"
            if lease["current_publication_id"] != publication_id:
                return "stale"
            if lease["latest_publication_id"] != pub["publication_id"]:
                return "stale"
            if pub["previous_publication_id"] != previous_publication_id:
                return "stale"
            if (
                not isinstance(pending, dict)
                or pending.get("id") != rollback_id
                or pending.get("status") not in {"requested", "running"}
            ):
                return "stale"

            previous = self._publication(session, previous_publication_id, lock=True)
            if previous is None:
                return "stale"
            if previous["target"] != pub["target"]:
                return "stale"
            if previous["status"] != "published" or not previous["remote_id"]:
                return "stale"

            running = {
                **evidence,
                "rollback": {
                    **pending,
                    "status": "running",
                    "started_at": _utcnow_iso(),
                },
            }
            session.execute(
                update(static_publications)
                .where(static_publications.c.id == publication_id)
                .values(evidence=running)
            )
            restored_remote_id = restore_remote(previous["remote_id"], previous["manifest_digest"])
            if not isinstance(restored_remote_id, str) or not restored_remote_id.strip():
                raise RuntimeError("rollback adapter returned an empty remote id")

            completed = {
                **running,
                "rollback": {
                    **running["rollback"],
                    "status": "succeeded",
                    "restored_remote_id": restored_remote_id,
                    "completed_at": _utcnow_iso(),
                },
            }
            session.execute(
                update(static_publications)
                .where(
                    static_publications.c.id == publication_id,
                    static_publications.c.status == "published",
                )
                .values(
                    status="rolled_back",
                    evidence=completed,
                    error_message=None,
                )
            )
            session.execute(
                update(publication_target_leases)
                .where(publication_target_leases.c.target == pub["target"])
                .values(current_publication_id=previous_publication_id)
            )
            _audit(
                session,
                actor_id=pending.get("requested_by") or pub["requested_by"],
                action="static_publication_rolled_back",
                publication_id=publication_id,
                old_value={
                    "current_publication_id": publication_id,
                    "remote_id": pub["remote_id"],
                },
                new_value={
                    "current_publication_id": previous_publication_id,
                    "restored_remote_id": restored_remote_id,
                    "rollback_id": rollback_id,
                },
            )
            return "rolled_back"

    def fail_rollback(
        self,
        *,
        publication_id: int,
        rollback_id: str,
        error_message: str,
        actor_id: object = None,
    ) -> bool:
        """Record failure while keeping the current deployment and pointer."""
        message = error_message[:4000]
        with get_db() as session:
            pub, lease, _target = self._locked_publication(session, publication_id)
            if pub is None or lease is None:
                return False
            evidence = _evidence(pub["evidence"])
            pending = evidence.get("rollback")
            if (
                not isinstance(pending, dict)
                or pending.get("id") != rollback_id
                or pending.get("status") == "succeeded"
            ):
                return False
            if pending.get("status") == "failed" and pending.get("error_message") == message:
                return False
            failed = {
                **evidence,
                "rollback": {
                    **pending,
                    "status": "failed",
                    "error_message": message,
                    "failed_at": _utcnow_iso(),
                },
            }
            session.execute(
                update(static_publications)
                .where(static_publications.c.id == publication_id)
                .values(evidence=failed, error_message=message)
            )
            _audit(
                session,
                actor_id=actor_id or pub["requested_by"],
                action="static_publication_rollback_failed",
                publication_id=publication_id,
                old_value={"current_publication_id": lease["current_publication_id"]},
                new_value={"rollback_id": rollback_id, "error_message": message},
            )
            return True


__all__ = ["PublicationStateStore"]
