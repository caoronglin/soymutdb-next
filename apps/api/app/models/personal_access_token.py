"""Personal access tokens (admin-issued API credentials).

A token is shown exactly once, at creation. Only a SHA-256 digest is
stored, so a database leak cannot be replayed against the API. The prefix
is stored in clear because the console must show *which* token is which
without being able to use it.
"""

from __future__ import annotations

import uuid
from datetime import datetime

from sqlalchemy import (
    DateTime,
    ForeignKey,
    Index,
    String,
    Text,
    func,
)
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PG_UUID
from sqlalchemy.orm import Mapped, mapped_column

from .base import Base, TimestampMixin


class PersonalAccessToken(Base, TimestampMixin):
    """One admin-issued API credential."""

    __tablename__ = "personal_access_tokens"

    id: Mapped[uuid.UUID] = mapped_column(
        PG_UUID(as_uuid=True),
        primary_key=True,
        default=uuid.uuid4,
        server_default=func.gen_random_uuid(),
    )
    name: Mapped[str] = mapped_column(String(128), nullable=False)
    #: The first 12 characters of the plaintext token, for display only.
    prefix: Mapped[str] = mapped_column(String(16), nullable=False, index=True)
    #: SHA-256 of the plaintext token; the plaintext itself is never stored.
    token_hash: Mapped[str] = mapped_column(String(64), nullable=False, unique=True)
    scopes: Mapped[list] = mapped_column(JSONB, nullable=False, default=list)
    created_by: Mapped[uuid.UUID | None] = mapped_column(
        PG_UUID(as_uuid=True),
        ForeignKey("users.id", ondelete="SET NULL"),
        nullable=True,
    )
    last_used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)

    __table_args__ = (Index("ix_pat_active", "revoked_at", "expires_at"),)

    @property
    def is_active(self) -> bool:
        """A token is usable while it is neither revoked nor expired."""
        if self.revoked_at is not None:
            return False
        if self.expires_at is not None:
            now = datetime.now(self.expires_at.tzinfo)
            return self.expires_at > now
        return True

    def __repr__(self) -> str:
        return f"<PersonalAccessToken id={self.id} name={self.name!r}>"


__all__ = ["PersonalAccessToken"]
