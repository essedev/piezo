"""Songs that can be judged (G3), on real Postgres with the real CLAP model: the embedding of a
song render and of its song, the page's API (list, listen, judge, keep, forget), likeness of
songs, the judgments MCP clients read, and embed-missing for songs rendered without CLAP."""

import io
from datetime import UTC, datetime, timedelta
from pathlib import Path
from typing import Any

import numpy as np
import pytest
import soundfile
from httpx import AsyncClient
from sqlalchemy import select, update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.audio.models import AudioFile
from app.clap import EMBEDDING_MODEL, runtime
from app.core.config import get_settings
from app.render import cli
from app.songs.models import SavedSong, SongRender
from app.songs.render import request_render
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.test_auth import log_in
from tests.test_mcp_tools import sessions
from tests.test_songs import bare, clip

__all__ = ["sessions"]  # fixture


def drone() -> dict[str, Any]:
    """A low held note: one song."""
    return {"id": "drone", "patch": bare(0.0), "clips": [clip(0, [(0, 36, 6)], length=8)]}


def plucks() -> dict[str, Any]:
    """Quick high notes: a song that sounds nothing like the drone."""
    notes = [(i * 0.5, [72, 76, 79, 84][i % 4], 0.2) for i in range(12)]
    return {"id": "plucks", "patch": bare(1.0), "clips": [clip(0, notes, length=8)]}


async def made_song(client: AsyncClient, token: str, title: str, track: dict[str, Any]) -> str:
    failed, made = await call_tool(
        client, token, "create_song", {"title": title, "tempo_bpm": 120, "tracks": [track]}
    )
    assert not failed, made
    song_id: str = made["song_id"]
    return song_id


async def rendered(client: AsyncClient, token: str, song_id: str) -> dict[str, Any]:
    failed, done = await call_tool(client, token, "render_song", {"song_id": song_id, "wait_s": 50})
    assert not failed and done["status"] == "done", done
    data: dict[str, Any] = done
    return data


async def test_judging_a_song_render_keeps_it_and_tells_the_agent(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as page:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        await log_in(page, user.email)
        low = await made_song(page, token, "Bordone", drone())
        high = await made_song(page, token, "Pizzicati", plucks())
        low_render = await rendered(page, token, low)
        high_render = await rendered(page, token, high)

        async with sessions() as session:
            row = await session.get(SongRender, low_render["render_id"])
            song = await session.get(SavedSong, low)
            assert row is not None and song is not None
            assert row.embedding_model == EMBEDDING_MODEL
            assert song.embedding_version == 1
            assert np.allclose(np.asarray(song.audio_embedding), np.asarray(row.audio_embedding))

        listed = (await page.get("/api/songs")).json()
        assert [s["title"] for s in listed] == ["Pizzicati", "Bordone"]
        assert listed[1]["render"]["id"] == low_render["render_id"]
        assert listed[1]["render"]["kept"] is False and listed[1]["judgment"] is None
        audio = await page.get(listed[1]["render"]["audio_url"])
        assert audio.status_code == 200 and audio.headers["content-type"] == "audio/flac"
        samples, rate = soundfile.read(io.BytesIO(audio.content))
        assert rate == 48000 and np.abs(samples).max() > 0.01

        judge_url = f"/api/songs/{low}/renders/{low_render['render_id']}/annotations"
        empty = await page.post(judge_url, json={"words": [" "]})
        assert empty.status_code == 422
        wrong = await page.post(
            f"/api/songs/{low}/renders/{high_render['render_id']}/annotations",
            json={"valence": 0.1},
        )
        assert wrong.status_code == 404
        judged = await page.post(
            judge_url,
            json={"valence": -0.4, "arousal": -0.7, "words": ["Cupo", "fermo"], "note": "ok"},
        )
        assert judged.status_code == 201, judged.text
        judgment = judged.json()
        assert judgment["words"] == ["cupo", "fermo"] and judgment["song_version"] == 1

        # A day later the other render and its files are gone; the judged one stays.
        async with sessions() as session:
            past = datetime.now(UTC) - timedelta(seconds=1)
            await session.execute(
                update(SongRender).where(SongRender.expires_at.is_not(None)).values(expires_at=past)
            )
            await session.execute(
                update(AudioFile).where(AudioFile.expires_at.is_not(None)).values(expires_at=past)
            )
            await session.commit()
        detail = (await page.get(f"/api/songs/{low}")).json()
        assert detail["render"]["kept"] is True and detail["render"]["expires_at"] is None
        assert [j["id"] for j in detail["judgments"]] == [judgment["id"]]
        assert (await page.get(detail["render"]["audio_url"])).status_code == 200
        assert (await page.get(f"/api/songs/{high}")).json()["render"] is None
        # The song keeps its sound after its render expired: likeness still works.
        similar = (await page.get(f"/api/songs/{low}/similar")).json()
        assert [s["id"] for s in similar] == [high]
        assert -1 <= similar[0]["similarity"] < 0.95

        failed, songs = await call_tool(page, token, "list_songs")
        assert not failed
        by_title = {s["title"]: s for s in songs["songs"]}
        assert by_title["Bordone"]["judgment"]["words"] == ["cupo", "fermo"]
        assert by_title["Pizzicati"]["judgment"] is None
        failed, one = await call_tool(page, token, "get_song", {"song_id": low})
        assert one["judgments"][0]["valence"] == -0.4
        failed, found = await call_tool(page, token, "search_songs", {"like_song_id": high})
        assert not failed, found
        assert [s["song_id"] for s in found["songs"]] == [low]
        failed, found = await call_tool(
            page, token, "search_songs", {"description": "a deep buzzing bass drone"}
        )
        assert not failed, found
        assert found["songs"][0]["song_id"] == low
        failed, error = await call_tool(page, token, "search_songs", {})
        assert failed and "either" in error

        gone = await page.request(
            "DELETE", f"/api/songs/{low}/annotations/{judgment['id']}", json={}
        )
        assert gone.status_code == 204
        detail = (await page.get(f"/api/songs/{low}")).json()
        assert detail["judgments"] == [] and detail["render"]["kept"] is True
        again = await page.request(
            "DELETE", f"/api/songs/{low}/annotations/{judgment['id']}", json={}
        )
        assert again.status_code == 404


async def test_embed_missing_measures_songs_rendered_without_clap(
    sessions: async_sessionmaker[AsyncSession], tmp_path: Path, monkeypatch: pytest.MonkeyPatch
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        song_id = await made_song(client, token, "Senza", drone())
        runtime.forget()
        monkeypatch.setattr(get_settings(), "clap_dir", tmp_path)
        try:
            await rendered(client, token, song_id)
        finally:
            monkeypatch.undo()
            runtime.forget()
        async with sessions() as session:
            song = await session.get(SavedSong, song_id)
            assert song is not None and song.audio_embedding is None

        out = io.StringIO()
        assert await cli.run(["embed-missing"], sessions, stdout=out) == 0, out.getvalue()
        assert "embedding dei brani calcolati: 1" in out.getvalue()
        async with sessions() as session:
            song = await session.get(SavedSong, song_id)
            render = await session.scalar(select(SongRender).where(SongRender.song_id == song_id))
            assert song is not None and render is not None
            assert song.embedding_model == render.embedding_model == EMBEDDING_MODEL
            assert song.embedding_version == 1
        # Asking again finds the same render: nothing rendered twice.
        async with sessions() as session:
            again, existed = await request_render(app, sessions, user.id, song.id, stems=False)
            assert existed and again.id == render.id


async def test_retention_neither_renews_a_link_nor_reuses_missing_stems(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as page:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        await log_in(page, user.email)
        song_id = await made_song(page, token, "Coda", drone())
        args = {"song_id": song_id, "stems": True, "wait_s": 50}
        _, first = await call_tool(page, token, "render_song", args)
        rid = first["render_id"]
        url = f"/api/songs/{song_id}/renders/{rid}"
        assert (await page.post(f"{url}/annotations", json={"note": "ok"})).status_code == 201
        mix = first["mix"]["audio"]
        assert (await page.get(mix["url"])).status_code == 200
        past = datetime.now(UTC) - timedelta(seconds=1)
        async with sessions() as session, session.begin():
            await session.execute(
                update(AudioFile)
                .where(AudioFile.song_render_id == rid, AudioFile.track_id.is_not(None))
                .values(expires_at=past)
            )
        _, second = await call_tool(page, token, "render_song", args)
        assert second["render_id"] != rid and second["tracks"][0]["audio"]
        _, kept = await call_tool(page, token, "get_song_render", {"render_id": rid})
        assert kept["kept"] and kept["mix"]["audio"]["expires_at"] == mix["expires_at"]
        async with sessions() as session, session.begin():
            await session.execute(
                update(AudioFile)
                .where(AudioFile.song_render_id == rid)
                .values(link_expires_at=past)
            )
        assert (await page.get(mix["url"])).status_code == 404
        assert (await page.get(first["wav_url"])).status_code == 404
        assert (await page.get(first["stems_zip_url"])).status_code == 404
        assert (await page.get(f"{url}/download/wav")).status_code == 200
        assert (await page.get(f"{url}/download/stems.zip")).status_code == 404
        assert (await page.get(f"{url}/audio")).status_code == 200
        _, old = await call_tool(page, token, "get_song_render", {"render_id": rid})
        assert old["mix"]["audio"] is None
