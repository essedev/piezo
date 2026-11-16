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


@lru_cache
def get_settings() -> Settings:
    """The process-wide settings, read once."""
    return Settings()
