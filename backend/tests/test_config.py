"""What the settings derive from each other, so that a self-hosted piezo sets only PUBLIC_URL."""

from pathlib import Path

import pytest
from pydantic import ValidationError
from sqlalchemy import make_url

from app.core.config import Settings


@pytest.fixture(autouse=True)
def bare_environment(monkeypatch: pytest.MonkeyPatch) -> None:
    """Defaults alone: neither the shell nor the repo's .env."""
    for name in ("PUBLIC_URL", "ALLOWED_ORIGINS", "COOKIE_SECURE", "DATABASE_URL"):
        monkeypatch.delenv(name, raising=False)
    monkeypatch.setitem(Settings.model_config, "env_file", None)


def test_the_public_origin_may_always_use_the_cookie() -> None:
    settings = Settings(public_url="https://piezo.example/", allowed_origins=[])
    assert settings.allowed_origins == ["https://piezo.example"]


def test_the_cookie_is_secure_over_https_unless_told_otherwise() -> None:
    assert Settings(public_url="https://piezo.example").cookie_secure is True
    assert Settings(public_url="http://localhost:4696").cookie_secure is False
    assert Settings(public_url="https://piezo.example", cookie_secure=False).cookie_secure is False


def test_the_database_password_comes_from_its_file(tmp_path: Path) -> None:
    secret = tmp_path / "password"
    secret.write_text("p@ss/word%\n")
    settings = Settings(
        database_url="postgresql+asyncpg://piezo@db:5432/piezo", database_password_file=secret
    )
    url = make_url(settings.database_url)
    assert (url.username, url.password, url.host) == ("piezo", "p@ss/word%", "db")

    secret.write_text("\n")
    with pytest.raises(ValidationError, match="is empty"):
        Settings(database_password_file=secret)
