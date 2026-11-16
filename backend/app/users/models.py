"""Who uses piezo. Registration is closed: accounts are created with a command."""

from sqlalchemy import CheckConstraint, Index, Text, text
from sqlalchemy.orm import Mapped, mapped_column

from app.core.db import Entity


class User(Entity):
    """An account: every other row of the user's data points here."""

    __tablename__ = "user"
    __table_args__ = (
        # Stored lowercased, so the unique index below is case-insensitive.
        CheckConstraint("email = lower(email)", name="email_lowercase"),
        Index(
            "uq_user_email_active",
            "email",
            unique=True,
            postgresql_where=text("deleted_at IS NULL"),
        ),
    )

    email: Mapped[str] = mapped_column(Text)
    password_hash: Mapped[str] = mapped_column(Text)
    display_name: Mapped[str] = mapped_column(Text)
