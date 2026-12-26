"""The library of voices (S5), on real Postgres: which saved patches are voices, the taste they
take from the moments and song renders that used them, and the MCP writes that put a voice in
the live patch, bring a copy up to date and save a sub-patch as a voice."""

from typing import Any

from httpx import AsyncClient
from sqlalchemy import update
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.engine.catalog import get_catalog
from app.library.given import given_patch
from app.library.service import create_patch
from app.moments.sequence import Note
from app.moments.service import add_annotation, create_moment
from app.patch.models import SavedPatch
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.moment_support import played_patch
from tests.test_auth import log_in
from tests.test_mcp_tools import sessions

__all__ = ["sessions"]  # fixture


def voice_graph(shape: float = 0.3) -> dict[str, Any]:
    """A bass voice: an Ingresso for the pitch, an oscillator, an Uscita, a knob for its tune."""
    return {
        "schema_version": 4,
        "modules": [
            {"id": "altezza", "type": "inlet", "params": {}, "label": "Altezza"},
            {
                "id": "cristallo-1",
                "type": "osc",
                "params": {"tune": 0.0, "shape": shape, "level": 0.8, "drift": 0.1},
            },
            {"id": "uscita", "type": "outlet", "params": {}, "label": "Uscita"},
        ],
        "cables": [
            {
                "from": {"module": "altezza", "port": "out"},
                "to": {"module": "cristallo-1", "port": "pitch"},
            },
            {
                "from": {"module": "cristallo-1", "port": "out"},
                "to": {"module": "uscita", "port": "in"},
            },
        ],
        "layout": {
            "modules": {
                "altezza": {"x": 0, "y": 0},
                "cristallo-1": {"x": 260, "y": 0},
                "uscita": {"x": 520, "y": 0},
            }
        },
        "macros": [
            {
                "id": "intonazione",
                "label": "Intonazione",
                "min": 0,
                "max": 1,
                "default": 0,
                "scale": "linear",
                "targets": [{"module": "cristallo-1", "param": "tune", "min": 0, "max": 12}],
            }
        ],
    }


def played_with(definition_id: str, definition: dict[str, Any]) -> dict[str, Any]:
    """A patch that plays a voice from its keyboard to the speaker."""
    return {
        "schema_version": 4,
        "modules": [
            {"id": "tastiera-1", "type": "keyboard", "params": {}},
            {"id": "basso-1", "type": f"sub:{definition_id}", "params": {}},
            {"id": "altoparlante-1", "type": "output", "params": {}},
        ],
        "cables": [
            {
                "from": {"module": "tastiera-1", "port": "pitch"},
                "to": {"module": "basso-1", "port": "altezza"},
            },
            {
                "from": {"module": "basso-1", "port": "uscita"},
                "to": {"module": "altoparlante-1", "port": "left"},
            },
        ],
        "definitions": {definition_id: definition},
    }


def own(listed: dict[str, Any]) -> list[dict[str, Any]]:
    """The user's voices of a list, without the factory's."""
    return [v for v in listed["voices"] if not v["id"].startswith("factory:")]


async def definitions(page: AsyncClient, token: str) -> dict[str, Any]:
    failed, got = await call_tool(page, token, "get_patch", {})
    assert not failed, got
    found: dict[str, Any] = got["patch"]["definitions"]
    return found


async def test_voices_take_the_taste_of_the_music_they_played_in(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    catalog = get_catalog()
    async with mcp_app(sessions) as app, browser(app) as page:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        await log_in(page, user.email)
        async with sessions() as session, session.begin():
            bass = await create_patch(
                session, user.id, name="Basso", graph=voice_graph(), catalog=catalog
            )
            await create_patch(
                session, user.id, name="Pad", graph=voice_graph(0.8), catalog=catalog
            )
            await create_patch(
                session, user.id, name="Intera", graph=played_patch(catalog), catalog=catalog
            )
        failed, listed = await call_tool(page, token, "list_voices", {})
        assert not failed, listed
        # A patch that plays alone, with no Uscita, is not a voice; untried voices by name.
        assert [v["name"] for v in own(listed)] == ["Basso", "Pad"]
        assert listed["voices"][0]["inputs"] == [{"id": "altezza", "label": "Altezza"}]
        assert listed["voices"][0]["knobs"][0]["id"] == "intonazione"
        assert listed["voices"][0]["taste"]["judged"] == 0

        failed, got = await call_tool(page, token, "get_voice", {"voice_id": str(bass.id)})
        assert not failed, got
        assert got["definition"]["source_patch_id"] == str(bass.id)
        track = {
            "id": "basso",
            "patch": played_with(got["definition_id"], got["definition"]),
            "clips": [
                {
                    "start_beat": 0,
                    "length_beats": 4,
                    "notes": [{"beat": 0, "note": 36, "velocity": 0.8, "length_beats": 2}],
                }
            ],
        }
        failed, song = await call_tool(
            page, token, "create_song", {"title": "Col basso", "tracks": [track]}
        )
        assert not failed, song
        failed, done = await call_tool(
            page, token, "render_song", {"song_id": song["song_id"], "wait_s": 50}
        )
        assert not failed and done["status"] == "done", done
        judged = await page.post(
            f"/api/songs/{song['song_id']}/renders/{done['render_id']}/annotations",
            json={"valence": 0.6, "arousal": -0.2, "words": ["profondo"]},
        )
        assert judged.status_code == 201, judged.text
        async with sessions() as session, session.begin():
            moment = await create_moment(
                session,
                user.id,
                patch=given_patch(track["patch"], catalog),
                patch_id=None,
                notes=[Note(time_s=0.0, note=40, velocity=0.8, duration_s=0.5)],
                duration_s=1.0,
                tempo_bpm=None,
                title=None,
            )
            await add_annotation(
                session,
                moment,
                render_id=None,
                valence=-0.4,
                arousal=0.2,
                words=["profondo", "cupo"],
                note=None,
            )

        failed, listed = await call_tool(page, token, "list_voices", {})
        assert not failed, listed
        first = listed["voices"][0]
        assert first["name"] == "Basso"
        assert first["taste"] == {
            "judged": 2,
            "liked": 1,
            "valence": 0.1,
            "arousal": 0.0,
            "words": ["profondo", "cupo"],
        }
        assert own(listed)[1]["taste"]["judged"] == 0
        # The page reads the same library, with each voice's patch to copy.
        voices = (await page.get("/api/voices")).json()
        assert [v["name"] for v in voices if v["factory"] is None] == ["Basso", "Pad"]
        assert voices[0]["taste"]["liked"] == 1 and voices[0]["inputs"] == ["altezza"]
        assert voices[0]["patch"]["macros"][0]["id"] == "intonazione"


async def test_an_agent_puts_a_voice_in_the_patch_refreshes_it_and_saves_one(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    catalog = get_catalog()
    async with mcp_app(sessions) as app, browser(app) as page:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        async with sessions() as session, session.begin():
            bass = await create_patch(
                session, user.id, name="Basso", graph=voice_graph(), catalog=catalog
            )
            whole = await create_patch(
                session, user.id, name="Intera", graph=played_patch(catalog), catalog=catalog
            )
        failed, added = await call_tool(page, token, "add_voice", {"voice_id": str(bass.id)})
        assert not failed, added
        assert added["module_id"] == "basso-1" and added["definition"] == "basso"
        assert (await definitions(page, token))["basso"]["source_patch_id"] == str(bass.id)
        # Another instance shares the copy already there.
        failed, again = await call_tool(page, token, "add_voice", {"voice_id": str(bass.id)})
        assert not failed, again
        assert again["module_id"] == "basso-2"
        assert list(await definitions(page, token)) == ["basso"]
        failed, error = await call_tool(page, token, "add_voice", {"voice_id": str(whole.id)})
        assert failed and "not a voice" in error

        # The saved voice changes: the copy stays as it was until it is refreshed.
        async with sessions() as session, session.begin():
            await session.execute(
                update(SavedPatch)
                .where(SavedPatch.id == bass.id)
                .values(graph=voice_graph(shape=0.9))
            )
        failed, got = await call_tool(page, token, "get_patch", {"definition": "basso"})
        assert not failed and '"shape": 0.3' in str(got).replace("'", '"'), got
        failed, refreshed = await call_tool(page, token, "refresh_voice", {"definition": "basso"})
        assert not failed, refreshed
        inside = (await definitions(page, token))["basso"]["patch"]["modules"]
        assert next(m for m in inside if m["id"] == "cristallo-1")["params"]["shape"] == 0.9
        failed, error = await call_tool(page, token, "refresh_voice", {"definition": "nessuna"})
        assert failed and "no definition" in error

        failed, saved = await call_tool(
            page, token, "save_voice", {"definition": "basso", "name": "Basso mio"}
        )
        assert not failed, saved
        linked = (await definitions(page, token))["basso"]
        assert linked["source_patch_id"] == saved["voice_id"] != str(bass.id)
        failed, listed = await call_tool(page, token, "list_voices", {})
        assert not failed, listed
        names = {v["name"]: v for v in own(listed)}
        assert set(names) == {"Basso", "Basso mio"}
        assert names["Basso mio"]["in_live_patch"] == "basso"
        assert "in_live_patch" not in names["Basso"]
