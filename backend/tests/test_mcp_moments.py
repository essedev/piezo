"""The MCP tools that hear in numbers: render_patch on the live patch, list_moments and
get_moment on the user's library. Real Postgres, real OAuth tokens with patch:read only:
rendering and reading moments never need the write permission."""

import json
from pathlib import Path
from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.engine.catalog import get_catalog
from app.moments import service
from app.moments.sequence import Note
from app.patch.models import LivePatch
from app.patch.schema import Patch
from app.render.features import FEATURES_VERSION
from app.render.service import ensure_render
from app.users.models import User
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.moment_support import phrase, played_patch
from tests.test_mcp_tools import sessions

__all__ = ["sessions"]  # fixture

# Oscillator to filter to output, its keyboard unconnected: it drones by itself.
DRONE = Path(__file__).resolve().parents[2] / "contracts" / "patches" / "base.json"


async def give_live_patch(
    sessions: async_sessionmaker[AsyncSession], user: User, patch: dict[str, Any]
) -> None:
    async with sessions() as session:
        session.add(LivePatch(user_id=user.id, patch=patch, version=3))
        await session.commit()


async def test_render_patch_measures_the_live_patch(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions, scopes=["patch:read"])
        failed, error = await call_tool(client, token, "render_patch")
        assert failed and "Nothing to render" in error
        await give_live_patch(sessions, user, played_patch(get_catalog()))

        failed, heard = await call_tool(client, token, "render_patch")
        assert not failed, heard
        # One test note: middle C held one second, then two seconds of release.
        assert heard["rendered"]["notes"] == 1 and heard["rendered"]["duration_s"] == 3.0
        assert heard["version"] == 3
        assert heard["features"]["register"]["pitch_name"] == "C4"
        assert any(line.startswith("Pitch C4") for line in heard["hearing"])
        assert set(heard["guide"]) == set(heard["features"]) - {"version"}
        assert "notes_ignored" not in heard

        notes = phrase(note=45, count=4)
        failed, phrased = await call_tool(client, token, "render_patch", {"notes": notes})
        assert not failed, phrased
        assert phrased["features"]["register"]["pitch_name"] == "A2"
        assert phrased["features"]["tempo"]["source"] == "notes"

        failed, error = await call_tool(
            client, token, "render_patch", {"notes": notes, "duration_s": 1.0}
        )
        assert failed and "Invalid notes" in error
        failed, error = await call_tool(client, token, "render_patch", {"loud": True})
        assert failed


async def test_render_patch_tells_when_notes_reach_nothing(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions, scopes=["patch:read"])
        await give_live_patch(sessions, user, json.loads(DRONE.read_text()))
        failed, alone = await call_tool(client, token, "render_patch")
        assert not failed, alone
        assert (alone["rendered"]["notes"], alone["rendered"]["duration_s"]) == (0, 4.0)
        assert alone["features"]["level"]["silent"] is False
        failed, ignored = await call_tool(client, token, "render_patch", {"notes": phrase()})
        assert "reached nothing" in ignored["notes_ignored"]


async def test_render_patch_measures_what_a_saved_moment_measures(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    patch = played_patch(get_catalog(), {"cristallo-1": {"shape": 0.7}})
    notes = phrase(note=50, count=3)
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions, scopes=["patch:read"])
        await give_live_patch(sessions, user, patch)
        failed, heard = await call_tool(client, token, "render_patch", {"notes": notes})
        assert not failed, heard
        async with sessions() as session:
            moment = await service.create_moment(
                session,
                user.id,
                patch=Patch.model_validate(patch),
                patch_id=None,
                notes=[Note.model_validate(n) for n in notes],
                duration_s=heard["rendered"]["duration_s"],
                tempo_bpm=None,
                title=None,
            )
            render, _ = await ensure_render(session, moment)
        assert render.features == heard["features"]


async def test_list_and_get_moments(sessions: async_sessionmaker[AsyncSession]) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions, scopes=["patch:read"])
        failed, empty = await call_tool(client, token, "list_moments")
        assert not failed and empty == {"moments": [], "next_before": None}
        async with sessions() as session:
            ids = []
            for title in ("alba", "notte"):
                moment = await service.create_moment(
                    session,
                    user.id,
                    patch=Patch.model_validate(played_patch(get_catalog())),
                    patch_id=None,
                    notes=[Note.model_validate(n) for n in phrase(count=2)],
                    duration_s=2.0,
                    tempo_bpm=None,
                    title=title,
                )
                await ensure_render(session, moment)
                ids.append(moment.id)
            await service.add_annotation(
                session,
                moment,
                render_id=None,
                valence=-0.6,
                arousal=-0.3,
                words=["malinconico"],
                note=None,
            )
            await session.commit()

        failed, listed = await call_tool(client, token, "list_moments", {"limit": 1})
        assert not failed, listed
        (latest,) = listed["moments"]
        assert (latest["title"], latest["judgments"]) == ("notte", 1)
        assert latest["judgment"]["words"] == ["malinconico"]
        assert latest["measures"]["pitch_name"] == "A3"
        failed, rest = await call_tool(
            client, token, "list_moments", {"before": listed["next_before"]}
        )
        assert [m["title"] for m in rest["moments"]] == ["alba"]
        assert rest["moments"][0]["judgment"] is None

        failed, full = await call_tool(client, token, "get_moment", {"moment_id": str(ids[1])})
        assert not failed, full
        assert full["notes"] == phrase(count=2)
        assert len(full["patch"]["modules"]) == 5
        assert any("keyboard" in line for line in full["summary"])
        (render,) = full["renders"]
        assert (
            render["current_engine"] is True and render["features"]["version"] == FEATURES_VERSION
        )
        assert full["judgments"][0]["valence"] == -0.6

        stranger, _ = await access_token(app, sessions, scopes=["patch:read"])
        failed, error = await call_tool(client, stranger, "get_moment", {"moment_id": str(ids[1])})
        assert failed and "No moment" in error
        failed, theirs = await call_tool(client, stranger, "list_moments")
        assert theirs["moments"] == []


async def test_open_patch_opens_the_patch_of_a_moment(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions)
        async with sessions() as session:
            moment = await service.create_moment(
                session,
                user.id,
                patch=Patch.model_validate(played_patch(get_catalog())),
                patch_id=None,
                notes=[],
                duration_s=1.0,
                tempo_bpm=None,
                title="Notte",
            )
            await session.commit()
        failed, opened = await call_tool(
            client, token, "open_patch", {"moment_id": str(moment.id), "note": "Riapro Notte"}
        )
        assert not failed, opened
        assert opened["document"] == {"id": None, "name": "Notte", "dirty": False}
        failed, error = await call_tool(
            client, token, "open_patch", {"moment_id": str(moment.id), "demo_id": "basso"}
        )
        assert failed and "exactly one" in error
