"""Rounds of drafts (G4) on real Postgres: an agent opens a round and writes drafts with their
commitments, discards one with the reason; the page lists the round, plays a draft and records
the user's choice, which judges and keeps the render; the agent reads the choice back."""

from typing import Any

from sqlalchemy import func, select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.songs.drafts import MAX_DRAFTS_PER_ROUND
from app.songs.models import SavedSong, SongRender
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.test_auth import log_in
from tests.test_mcp_tools import sessions
from tests.test_song_taste import drone, plucks, rendered

__all__ = ["sessions"]  # fixture


async def draft(
    client: Any, token: str, round_id: str, title: str, track: dict[str, Any], lines: list[str]
) -> str:
    failed, made = await call_tool(
        client,
        token,
        "create_song",
        {
            "title": title,
            "tempo_bpm": 120,
            "tracks": [track],
            "round_id": round_id,
            "commitments": lines,
        },
    )
    assert not failed, made
    assert made["round_id"] == round_id and made["draft_status"] == "proposed"
    song_id: str = made["song_id"]
    return song_id


async def test_an_agent_proposes_drafts_and_the_user_chooses_one(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as page:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        await log_in(page, user.email)
        failed, opened = await call_tool(
            page,
            token,
            "start_round",
            {
                "title": "Teaser",
                "intent": "  Musica per un teaser   di 20 s ",
                "avoid": ["niente campanelli", " ", "niente campanelli", "non tutto sulla griglia"],
            },
        )
        assert not failed, opened
        round_id = opened["round_id"]
        assert opened["intent"] == "Musica per un teaser di 20 s"
        assert opened["avoid"] == ["niente campanelli", "non tutto sulla griglia"]

        failed, error = await call_tool(
            page, token, "create_song", {"title": "x", "round_id": round_id}
        )
        assert failed and "both round_id and commitments" in error
        failed, error = await call_tool(
            page,
            token,
            "create_song",
            {"title": "x", "round_id": round_id, "commitments": [" "]},
        )
        assert failed and "at least one commitment" in error

        dark = await draft(page, token, round_id, "Minimal", drone(), ["minimal", "un bordone"])
        bright = await draft(page, token, round_id, "2-step", plucks(), ["2-step", "pizzicati"])
        await rendered(page, token, dark)
        bright_render = await rendered(page, token, bright)

        failed, dropped = await call_tool(
            page, token, "discard_draft", {"song_id": bright, "reason": "  troppo brillante "}
        )
        assert not failed and dropped == {
            "song_id": bright,
            "status": "discarded",
            "reason": "troppo brillante",
        }
        failed, plain = await call_tool(
            page, token, "create_song", {"title": "Fuori", "tracks": [drone()]}
        )
        failed, error = await call_tool(
            page, token, "discard_draft", {"song_id": plain["song_id"], "reason": "no"}
        )
        assert failed and "not a draft" in error

        listed = (await page.get("/api/rounds")).json()
        assert [(r["title"], r["draft_count"], r["discarded_count"]) for r in listed] == [
            ("Teaser", 2, 1)
        ]
        detail = (await page.get(f"/api/rounds/{round_id}")).json()
        assert [d["title"] for d in detail["drafts"]] == ["Minimal", "2-step"]
        assert detail["drafts"][0]["commitments"] == ["minimal", "un bordone"]
        assert detail["drafts"][1]["status"] == "discarded"
        assert detail["drafts"][1]["discard_reason"] == "troppo brillante"
        minimal = detail["drafts"][0]
        assert minimal["render"] is not None and minimal["render"]["kept"] is False

        choose = f"/api/rounds/{round_id}/choose"
        empty = await page.post(
            choose, json={"song_id": dark, "render_id": minimal["render"]["id"]}
        )
        assert empty.status_code == 422
        outside = await page.post(
            choose,
            json={"song_id": plain["song_id"], "render_id": minimal["render"]["id"], "valence": 1},
        )
        assert outside.status_code == 404
        chosen = await page.post(
            choose,
            json={
                "song_id": dark,
                "render_id": minimal["render"]["id"],
                "valence": 0.3,
                "arousal": -0.2,
                "words": ["Notturno"],
            },
        )
        assert chosen.status_code == 201, chosen.text
        detail = (await page.get(f"/api/rounds/{round_id}")).json()
        assert detail["chosen_song_id"] == dark
        assert [d["status"] for d in detail["drafts"]] == ["chosen", "discarded"]
        assert detail["drafts"][0]["render"]["kept"] is True
        assert detail["drafts"][0]["judgment"]["words"] == ["notturno"]

        # The user has the last word: a discarded draft can be chosen, the first goes back.
        again = await page.post(
            choose,
            json={"song_id": bright, "render_id": bright_render["render_id"], "valence": 0.8},
        )
        assert again.status_code == 201, again.text
        detail = (await page.get(f"/api/rounds/{round_id}")).json()
        assert detail["chosen_song_id"] == bright
        assert [d["status"] for d in detail["drafts"]] == ["proposed", "chosen"]
        assert detail["drafts"][1]["discard_reason"] is None

        failed, seen = await call_tool(page, token, "get_round", {"round_id": round_id})
        assert not failed, seen
        assert seen["chosen_song_id"] == bright
        by_id = {d["song_id"]: d for d in seen["drafts"]}
        assert by_id[dark]["judgments"][0]["words"] == ["notturno"]
        assert by_id[bright]["render"]["kept"] is True
        assert by_id[dark]["render"]["measures"]["rms_dbfs"] is not None
        failed, rounds = await call_tool(page, token, "list_rounds")
        assert rounds["rounds"][0]["drafts"] == 2

        async with sessions() as session:
            kept = await session.scalar(
                select(func.count())
                .select_from(SongRender)
                .where(SongRender.user_id == user.id, SongRender.expires_at.is_(None))
            )
            assert kept == 2

        # Deleting the round takes its drafts with it, except the chosen one.
        gone = await page.request("DELETE", f"/api/rounds/{round_id}", json={})
        assert gone.status_code == 204
        assert (await page.get("/api/rounds")).json() == []
        assert (await page.get(f"/api/rounds/{round_id}")).status_code == 404
        titles = [s["title"] for s in (await page.get("/api/songs")).json()]
        assert sorted(titles) == ["2-step", "Fuori"]
        removed = await page.request("DELETE", f"/api/songs/{bright}", json={})
        assert removed.status_code == 204
        titles = [s["title"] for s in (await page.get("/api/songs")).json()]
        assert titles == ["Fuori"]


async def test_a_round_takes_a_limited_number_of_drafts(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        failed, opened = await call_tool(
            client, token, "start_round", {"title": "Molti", "intent": "prova"}
        )
        for i in range(MAX_DRAFTS_PER_ROUND):
            await draft(client, token, opened["round_id"], f"b{i}", drone(), [f"premessa {i}"])
        failed, error = await call_tool(
            client,
            token,
            "create_song",
            {
                "title": "troppe",
                "round_id": opened["round_id"],
                "commitments": ["una di troppo"],
            },
        )
        assert failed and "open another one" in error
        async with sessions() as session:
            count = await session.scalar(
                select(func.count()).select_from(SavedSong).where(SavedSong.user_id == user.id)
            )
            assert count == MAX_DRAFTS_PER_ROUND
