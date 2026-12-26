"""Backend settings, read from the environment (and the repo's .env in development)."""

from functools import lru_cache
from pathlib import Path
from typing import Self
from urllib.parse import urlsplit

from pydantic import field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict
from sqlalchemy import make_url

REPO_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """Every knob of the backend; the defaults run against the docker compose database."""

    # One .env at the repo root, shared with docker compose; real environment variables win.
    model_config = SettingsConfigDict(env_file=REPO_ROOT / ".env", extra="ignore")

    database_url: str = "postgresql+asyncpg://piezo:piezo@localhost:4692/piezo"
    # The password of database_url, read from a file instead: the self-hosted stack generates it
    # on the first start and no person ever sees it (compose.selfhost.yml).
    database_password_file: Path | None = None
    # The engine the browser runs: the backend reads the module catalog from the same binary.
    engine_wasm: Path = REPO_ROOT / "engine" / "build" / "engine.wasm"
    engine_bindings: Path = REPO_ROOT / "engine" / "bindings" / "python"
    # The Studio pages, a folder per language (en, it), which the MCP server hands to the LLM.
    module_docs: Path = REPO_ROOT / "engine" / "modules" / "docs"
    # The English names of modules, jacks and parameters (app/engine/labels.py).
    module_labels: Path = REPO_ROOT / "engine" / "modules" / "labels.en.json"
    # The demo patches, shared with the page: a manifest (order, title, description) and one
    # patch file per demo.
    demos_dir: Path = REPO_ROOT / "patches" / "demos"
    # The voices piezo comes with (app/library/factory.py).
    voices_dir: Path = REPO_ROOT / "patches" / "voices"
    # The songs it comes with (app/songs/examples.py).
    songs_dir: Path = REPO_ROOT / "patches" / "songs"
    # The CLAP export (scripts/export_clap.py, `make clap`): without it renders get no
    # embedding and search by description answers 503.
    clap_dir: Path = REPO_ROOT / "backend" / "models" / "clap"
    # Origins whose pages may call the API with the session cookie (CSRF check on unsafe
    # methods and on the WebSocket handshake). In development the page is Vite's. public_url is
    # always one of them.
    allowed_origins: list[str] = ["http://localhost:4690", "http://127.0.0.1:4690"]
    # The session cookie only travels over HTTPS. Left unset it follows the scheme of public_url.
    cookie_secure: bool = False
    # While no account exists, the page offers to create the first one (app/auth/first_account.py).
    # Only for an installation whose first visitor is its owner: compose.selfhost.yml turns it on.
    first_account_setup: bool = False
    # How often an open live socket checks that its session is still valid, in seconds. Logout
    # closes the sockets of its session at once; this catches revocations from other processes
    # (the account CLI) and expiry.
    live_session_check_seconds: float = 30.0
    # The public origin of piezo, as browsers and MCP clients reach it: the OAuth issuer and the
    # base of the MCP resource. In development the page is Vite's, which proxies the backend.
    public_url: str = "http://localhost:4690"
    # Dynamic client registration (RFC 7591), deprecated by the MCP specification and kept for
    # clients that do not support Client ID Metadata Documents yet.
    oauth_dynamic_registration: bool = True
    # Browser pages that may call /mcp besides piezo's own origin: MCP Inspector, which runs on
    # the computer of whoever uses it. Calls still need a bearer token: no cookie is read.
    mcp_allowed_origins: list[str] = ["http://localhost:6274", "http://127.0.0.1:6274"]

    @field_validator("public_url")
    @classmethod
    def _bare_origin(cls, value: str) -> str:
        # The issuer is compared as an exact string (RFC 9207): one spelling, no trailing slash.
        url = urlsplit(value.strip().rstrip("/"))
        if url.scheme not in ("http", "https") or not url.netloc:
            raise ValueError("PUBLIC_URL must be an http(s) origin, like https://piezo.example")
        if url.path or url.query or url.fragment or "@" in url.netloc:
            raise ValueError("PUBLIC_URL must be a bare origin, without path, query or user")
        return f"{url.scheme}://{url.netloc.lower()}"

    @model_validator(mode="after")
    def _derived(self) -> Self:
        if self.public_url not in self.allowed_origins:
            self.allowed_origins = [*self.allowed_origins, self.public_url]
        if "cookie_secure" not in self.model_fields_set:
            self.cookie_secure = self.public_url.startswith("https://")
        if self.database_password_file is not None:
            password = self.database_password_file.read_text().strip()
            if not password:
                raise ValueError(f"DATABASE_PASSWORD_FILE is empty: {self.database_password_file}")
            url = make_url(self.database_url).set(password=password)
            self.database_url = url.render_as_string(hide_password=False)
        return self


@lru_cache
def get_settings() -> Settings:
    """The process-wide settings, read once."""
    return Settings()
