"""Backend settings, read from the environment (and the repo's .env in development)."""

from functools import lru_cache
from pathlib import Path

from pydantic_settings import BaseSettings, SettingsConfigDict

REPO_ROOT = Path(__file__).resolve().parents[3]


class Settings(BaseSettings):
    """Every knob of the backend; the defaults run against the docker compose database."""

    # One .env at the repo root, shared with docker compose; real environment variables win.
    model_config = SettingsConfigDict(env_file=REPO_ROOT / ".env", extra="ignore")

    database_url: str = "postgresql+asyncpg://piezo:piezo@localhost:4692/piezo"
    # The engine the browser runs: the backend reads the module catalog from the same binary.
    engine_wasm: Path = REPO_ROOT / "engine" / "build" / "engine.wasm"
    engine_bindings: Path = REPO_ROOT / "engine" / "bindings" / "python"
    # Origins whose pages may call the API with the session cookie (CSRF check on unsafe
    # methods and on the WebSocket handshake). In development the page is Vite's.
    allowed_origins: list[str] = ["http://localhost:4690", "http://127.0.0.1:4690"]
    # The session cookie only travels over HTTPS; off in development, which runs on plain HTTP.
    cookie_secure: bool = False
    # How often an open live socket checks that its session is still valid, in seconds. Logout
    # closes the sockets of its session at once; this catches revocations from other processes
    # (the account CLI) and expiry.
    live_session_check_seconds: float = 30.0


@lru_cache
def get_settings() -> Settings:
    """The process-wide settings, read once."""
    return Settings()
