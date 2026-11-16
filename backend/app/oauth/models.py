"""Tables of the OAuth authorization server that protects /mcp (docs/features/mcp.md).

Every secret (request id, code, access and refresh token) is stored as its SHA-256 only.
Access that expires or is revoked uses expires_at and revoked_at; a retired client is soft
deleted. oauth_attempt is a technical log, like login_attempt: no updated_at, pruned.
"""

import uuid
from datetime import datetime
from typing import Any

from sqlalchemy import CheckConstraint, DateTime, ForeignKey, Index, Text, func, text
from sqlalchemy.dialects.postgresql import ARRAY, JSONB
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Base, Entity, Record

REGISTRATIONS = ("metadata_document", "dynamic")
TOKEN_KINDS = ("code", "access", "refresh")
ATTEMPT_KINDS = ("authorize", "register")


def _one_of(column: str, values: tuple[str, ...]) -> str:
    return f"{column} IN ({', '.join(repr(v) for v in values)})"


class OAuthClient(Entity):
    """An MCP client: the URL of its Client ID Metadata Document, or a dynamic registration."""

    __tablename__ = "oauth_client"
    __table_args__ = (
        CheckConstraint(_one_of("registration", REGISTRATIONS), name="registration"),
        Index(
            "uq_oauth_client_client_id_active",
            "client_id",
            unique=True,
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    client_id: Mapped[str] = mapped_column(Text)
    registration: Mapped[str] = mapped_column(Text)
    # Validated client metadata: client_name, redirect_uris, logo_uri, scope.
    metadata_: Mapped[dict[str, Any]] = mapped_column("metadata", JSONB)
    # Metadata documents only: when the cached copy must be fetched again (at most 60 minutes).
    metadata_expires_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class OAuthRequest(Record):
    """An authorization request waiting for the user on the consent page: short-lived, one use."""

    __tablename__ = "oauth_request"
    __table_args__ = (Index("ix_oauth_request_expires_at", "expires_at"),)

    request_hash: Mapped[str] = mapped_column(Text, unique=True)
    oauth_client_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("oauth_client.id"))
    redirect_uri: Mapped[str] = mapped_column(Text)
    scopes: Mapped[list[str]] = mapped_column(ARRAY(Text))
    state: Mapped[str | None] = mapped_column(Text)
    code_challenge: Mapped[str] = mapped_column(Text)
    resource: Mapped[str] = mapped_column(Text)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # Approved or denied: the request cannot be decided twice.
    decided_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class OAuthGrant(Record):
    """A user's consent to a client: the unit of revocation of every token it produced."""

    __tablename__ = "oauth_grant"
    __table_args__ = (
        Index("ix_oauth_grant_user_id", "user_id"),
        Index("ix_oauth_grant_oauth_client_id", "oauth_client_id"),
    )

    user_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("user.id"))
    oauth_client_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("oauth_client.id"))
    # As consented, implications expanded: the ceiling of every token of the grant.
    scopes: Mapped[list[str]] = mapped_column(ARRAY(Text))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class OAuthToken(Record):
    """An authorization code, access token or refresh token of a grant."""

    __tablename__ = "oauth_token"
    __table_args__ = (
        CheckConstraint(_one_of("kind", TOKEN_KINDS), name="kind"),
        Index("ix_oauth_token_grant_id", "grant_id"),
    )

    grant_id: Mapped[uuid.UUID] = mapped_column(ForeignKey("oauth_grant.id"))
    kind: Mapped[str] = mapped_column(Text)
    token_hash: Mapped[str] = mapped_column(Text, unique=True)
    # A refresh may narrow them, never widen: within the grant's scopes.
    scopes: Mapped[list[str]] = mapped_column(ARRAY(Text))
    resource: Mapped[str] = mapped_column(Text)
    code_challenge: Mapped[str | None] = mapped_column(Text)
    redirect_uri: Mapped[str | None] = mapped_column(Text)
    expires_at: Mapped[datetime] = mapped_column(DateTime(timezone=True))
    # A code is exchanged once, a refresh token rotates once: a second use is a replay.
    used_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    revoked_at: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))


class OAuthAttempt(Base):
    """One call to a public OAuth endpoint that costs work, the memory of its rate limit."""

    __tablename__ = "oauth_attempt"
    __table_args__ = (
        CheckConstraint(_one_of("kind", ATTEMPT_KINDS), name="kind"),
        Index("ix_oauth_attempt_kind_ip_created_at", "kind", "ip", "created_at"),
        Index("ix_oauth_attempt_created_at", "created_at"),
    )

    id: Mapped[uuid.UUID] = mapped_column(primary_key=True, default=uuid.uuid4)
    kind: Mapped[str] = mapped_column(Text)
    ip: Mapped[str] = mapped_column(Text)
    created_at: Mapped[datetime] = mapped_column(DateTime(timezone=True), server_default=func.now())
