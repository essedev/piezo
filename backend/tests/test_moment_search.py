"""CLAP embeddings of renders and the search built on them, on real Postgres with the real
model: the embedding stored with each render, search by description and by likeness through the
page's API and the MCP tools, the distance of render_patch from an intent, and the backend
without the model (renders still saved, embed-missing fills them in later)."""

import io
import uuid
from collections.abc import Iterator
from pathlib import Path
from typing import Any

import numpy as np
import pytest
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.clap import DIMENSIONS, EMBEDDING_MODEL, runtime
from app.core.config import get_settings
from app.engine.catalog import Catalog, get_catalog
from app.moments import service
from app.moments.sequence import Note
from app.patch.schema import Patch
from app.render import cli
from app.render.embedding import embed_flac
from app.render.models import Render, RenderAudio
from app.render.service import ensure_render
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.moment_support import played_patch
from tests.oauth_flow import new_user
from tests.test_library import act_as, logged_in
from tests.test_mcp_moments import give_live_patch
from tests.test_mcp_tools import sessions

__all__ = ["sessions"]  # fixture

# A low sawtooth held for seconds, and quick high square notes; CLAP tells them apart clearly
# (measured on these renders: 0.22 against -0.11, and 0.49 against -0.06).
DRONE_TEXT = "a deep buzzing bass drone"
PLUCK_TEXT = "fast short plucked arpeggio notes"
DRONE: dict[str, Any] = {
    "params": {"cristallo-1": {"shape": 0.0}, "respiro-1": {"attack": 0.3, "sustain": 1.0}},
    "notes": [{"time_s": 0.0, "note": 36, "velocity": 0.8, "duration_s": 5.5}],
    "duration_s": 6.0,
}
PLUCK: dict[str, Any] = {
    "params": {
        "cristallo-1": {"shape": 1.0},
        "respiro-1": {"attack": 0.002, "decay": 0.08, "sustain": 0.0, "release": 0.05},
    },
    "notes": [
        {"time_s": i * 0.2, "note": [72, 76, 79, 84][i % 4], "velocity": 0.8, "duration_s": 0.08}
        for i in range(25)
    ],
    "duration_s": 5.5,
}


@pytest.fixture
def no_clap(tmp_path: Path, monkeypatch: pytest.MonkeyPatch) -> Iterator[None]:
    """A backend whose model folder is empty, as before `make clap`."""
    runtime.forget()
    monkeypatch.setattr(get_settings(), "clap_dir", tmp_path)
    yield
    runtime.forget()


def body(sound: dict[str, Any], title: str, catalog: Catalog) -> dict[str, Any]:
    return {
        "title": title,
        "patch": played_patch(catalog, sound["params"]),
        "notes": sound["notes"],
        "duration_s": sound["duration_s"],
    }


async def save(client: AsyncClient, sound: dict[str, Any], title: str) -> uuid.UUID:
    response = await client.post("/api/moments", json=body(sound, title, get_catalog()))
    assert response.status_code == 201, response.text
    return uuid.UUID(response.json()["id"])


async def stored(session: AsyncSession, moment_id: uuid.UUID) -> tuple[Render, bytes]:
    render, audio = (
        await session.execute(
            select(Render, RenderAudio.content)
            .join(RenderAudio, RenderAudio.render_id == Render.id)
            .where(Render.moment_id == moment_id)
            .execution_options(populate_existing=True)
        )
    ).one()
    return render, audio


async def search(client: AsyncClient, path: str, **params: Any) -> list[str]:
    response = await client.get(path, params=params)
    assert response.status_code == 200, response.text
    data = response.json()
    assert data["model"] == EMBEDDING_MODEL and "cosine" in data["scale"]
    for hit in data["results"]:
        assert hit["distance"] == pytest.approx(1 - hit["similarity"])
        assert hit["moment"]["render"]["id"] == hit["render_id"]
    similarities = [hit["similarity"] for hit in data["results"]]
    assert similarities == sorted(similarities, reverse=True)
    return [hit["moment"]["title"] for hit in data["results"]]


async def test_a_render_stores_the_embedding_of_its_audio(
    client: AsyncClient, session: AsyncSession
) -> None:
    await logged_in(client, session)
    render, audio = await stored(session, await save(client, PLUCK, "pizzicato"))
    assert render.embedding_model == EMBEDDING_MODEL
    vector = np.asarray(render.audio_embedding)
    assert vector.shape == (DIMENSIONS,)
    assert np.linalg.norm(vector) == pytest.approx(1.0, abs=1e-5)
    # The embedding of the stored FLAC: computing it again from the audio gives it back.
    assert np.allclose(vector, embed_flac(audio), atol=1e-6)


async def test_search_finds_the_users_own_active_moments(
    client: AsyncClient, session: AsyncSession
) -> None:
    owner = await logged_in(client, session)
    drone = await save(client, DRONE, "bordone")
    await save(client, PLUCK, "pizzicato")
    gone = await save(client, DRONE, "cancellato")
    assert (await client.request("DELETE", f"/api/moments/{gone}", json={})).status_code == 204
    await logged_in(client, session)
    theirs = await save(client, DRONE, "di un altro")
    act_as(client, owner)

    status = await client.get("/api/moments/search/status")
    assert status.json() == {"by_description": True}
    assert await search(client, "/api/moments/search", text=DRONE_TEXT) == ["bordone", "pizzicato"]
    assert await search(client, "/api/moments/search", text=PLUCK_TEXT, limit=1) == ["pizzicato"]
    assert await search(client, f"/api/moments/{drone}/similar") == ["pizzicato"]

    missing = await client.get(f"/api/moments/{theirs}/similar")
    assert missing.status_code == 404
    assert missing.json()["detail"] == "momento non trovato"
    assert (await client.get(f"/api/moments/{gone}/similar")).status_code == 404
    blank = await client.get("/api/moments/search", params={"text": "   "})
    assert blank.status_code == 422
    assert (await client.get("/api/moments/search")).status_code == 422

    await session.execute(
        update(Render)
        .where(Render.moment_id == drone)
        .values(audio_embedding=None, embedding_model=None)
    )
    unembedded = await client.get(f"/api/moments/{drone}/similar")
    assert unembedded.status_code == 409
    assert "embedding" in unembedded.json()["detail"]
    assert await search(client, "/api/moments/search", text=DRONE_TEXT) == ["pizzicato"]


async def test_without_clap_moments_are_saved_and_search_says_why(
    client: AsyncClient, session: AsyncSession, no_clap: None, caplog: pytest.LogCaptureFixture
) -> None:
    await logged_in(client, session)
    moment = await save(client, PLUCK, "senza modello")
    render, _ = await stored(session, moment)
    assert render.audio_embedding is None and render.embedding_model is None
    assert "make clap" in caplog.text and "render without CLAP embedding" in caplog.text

    # The page asks before offering the search, and says it is off.
    status = await client.get("/api/moments/search/status")
    assert status.json() == {"by_description": False}
    response = await client.get("/api/moments/search", params={"text": PLUCK_TEXT})
    assert response.status_code == 503
    assert "CLAP" in response.json()["detail"]
    assert (await client.get(f"/api/moments/{moment}/similar")).status_code == 409


async def committed_moment(
    sessions: async_sessionmaker[AsyncSession],
    user_id: uuid.UUID,
    sound: dict[str, Any],
    title: str,
) -> uuid.UUID:
    """A moment of the user, rendered and committed as the page's API would."""
    async with sessions() as session:
        moment = await service.create_moment(
            session,
            user_id,
            patch=Patch.model_validate(played_patch(get_catalog(), sound["params"])),
            patch_id=None,
            notes=[Note.model_validate(n) for n in sound["notes"]],
            duration_s=sound["duration_s"],
            tempo_bpm=None,
            title=title,
        )
        await ensure_render(session, moment)
        await session.commit()
        return moment.id


async def test_embed_missing_fills_in_renders_made_without_clap(
    sessions: async_sessionmaker[AsyncSession], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with sessions() as session:
        user = await new_user(session)
    runtime.forget()
    monkeypatch.setattr(get_settings(), "clap_dir", tmp_path)
    without = await committed_moment(sessions, user.id, PLUCK, "senza")
    out = io.StringIO()
    assert await cli.run(["embed-missing"], sessions, stdout=out) == 1
    assert "CLAP non disponibile" in out.getvalue() and "make clap" in out.getvalue()
    monkeypatch.undo()
    runtime.forget()

    outdated = await committed_moment(sessions, user.id, PLUCK, "vecchio")
    async with sessions() as session:
        await session.execute(
            update(Render).where(Render.moment_id == outdated).values(embedding_model="old/0")
        )
        await session.commit()
    out = io.StringIO()
    assert await cli.run(["embed-missing"], sessions, stdout=out) == 0, out.getvalue()
    assert "embedding calcolati:" in out.getvalue()
    async with sessions() as session:
        for moment_id in (without, outdated):
            render, audio = await stored(session, moment_id)
            assert render.embedding_model == EMBEDDING_MODEL
            assert np.allclose(np.asarray(render.audio_embedding), embed_flac(audio), atol=1e-6)


async def test_mcp_search_and_the_distance_from_an_intent(
    sessions: async_sessionmaker[AsyncSession], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions, scopes=["patch:read"])
        await committed_moment(sessions, user.id, DRONE, "bordone")
        await committed_moment(sessions, user.id, PLUCK, "pizzicato")

        failed, found = await call_tool(
            client, token, "search_moments", {"description": PLUCK_TEXT, "limit": 2}
        )
        assert not failed, found
        assert [m["title"] for m in found["moments"]] == ["pizzicato", "bordone"]
        first = found["moments"][0]
        assert first["similarity"] > found["moments"][1]["similarity"]
        assert first["measures"]["pitch_name"] and first["judgment"] is None
        stranger, _ = await access_token(app, sessions, scopes=["patch:read"])
        failed, nothing = await call_tool(
            client, stranger, "search_moments", {"description": PLUCK_TEXT}
        )
        assert not failed and nothing["moments"] == []

        await give_live_patch(sessions, user, played_patch(get_catalog(), DRONE["params"]))
        closeness = {}
        for text in (DRONE_TEXT, PLUCK_TEXT):
            failed, heard = await call_tool(
                client, token, "render_patch", {"notes": DRONE["notes"], "intent": text}
            )
            assert not failed, heard
            assert heard["intent"]["text"] == text and "cosine" in heard["intent"]["scale"]
            closeness[text] = heard["intent"]["similarity"]
        assert closeness[DRONE_TEXT] > closeness[PLUCK_TEXT] + 0.1

        runtime.forget()
        monkeypatch.setattr(get_settings(), "clap_dir", tmp_path)
        try:
            failed, heard = await call_tool(
                client, token, "render_patch", {"notes": DRONE["notes"], "intent": DRONE_TEXT}
            )
            assert not failed and "not available" in heard["intent"]["error"]
            assert heard["features"]["level"]["silent"] is False
            failed, error = await call_tool(
                client, token, "search_moments", {"description": DRONE_TEXT}
            )
            assert failed and "not available" in error
        finally:
            monkeypatch.undo()
            runtime.forget()
