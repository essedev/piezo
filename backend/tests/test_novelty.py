"""The novelty of drafts (G5) on real Postgres with the real CLAP model: a draft that sounds like
a song already made is discarded by itself with the reason, its sisters in the round and the
drafts nobody chose do not count, and the threshold is the user's preference."""

from typing import Any

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.songs.novelty import DEFAULT_THRESHOLD
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.test_auth import log_in
from tests.test_drafts import draft
from tests.test_mcp_tools import sessions
from tests.test_song_taste import drone, made_song, plucks, rendered

__all__ = ["sessions"]  # fixture


async def test_a_draft_like_a_song_already_made_is_discarded_with_the_reason(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as page:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        await log_in(page, user.email)
        made = await made_song(page, token, "Bordone", drone())
        await rendered(page, token, made)

        async def round_with(title: str) -> str:
            failed, opened = await call_tool(
                page, token, "start_round", {"title": title, "intent": "prova"}
            )
            assert not failed, opened
            round_id: str = opened["round_id"]
            return round_id

        first = await round_with("Primo")
        same = await draft(page, token, first, "Uguale", drone(), ["un bordone"])
        twin = await draft(page, token, first, "Gemella", drone(), ["un altro bordone"])
        other = await draft(page, token, first, "Diversa", plucks(), ["pizzicati"])
        for song_id in (same, twin, other):
            await rendered(page, token, song_id)

        detail = (await page.get(f"/api/rounds/{first}")).json()
        assert detail["novelty_threshold"] == DEFAULT_THRESHOLD
        by_title: dict[str, Any] = {d["title"]: d for d in detail["drafts"]}
        # The same sound as Bordone: no novelty at all.
        for title in ("Uguale", "Gemella"):
            assert by_title[title]["novelty"] < 0.01
            assert by_title[title]["nearest_title"] == "Bordone"
            assert by_title[title]["status"] == "discarded"
            assert by_title[title]["discard_reason"].startswith("somiglia troppo a «Bordone»")
        # Its sisters do not count: the novelty of Diversa is against Bordone only.
        assert by_title["Diversa"]["nearest_title"] == "Bordone"
        assert by_title["Diversa"]["novelty"] > 0.05

        failed, seen = await call_tool(page, token, "get_round", {"round_id": first})
        assert not failed and seen["novelty_threshold"] == DEFAULT_THRESHOLD
        # The same reason for the agent, in English.
        reasons = {d["title"]: d["discard_reason"] for d in seen["drafts"]}
        assert reasons["Uguale"].startswith('too close to "Bordone"')
        assert {d["title"]: d["nearest_song_id"] for d in seen["drafts"]}["Uguale"] == made

        # A lower threshold lets a close draft through; a draft nobody chose is not "made".
        saved = await page.put(
            "/api/me/preferences", json={"features": {}, "novelty_threshold": 0.0}
        )
        assert saved.status_code == 200, saved.text
        assert (await page.get("/api/me/preferences")).json()["novelty_threshold"] == 0.0
        second = await round_with("Secondo")
        close = await draft(page, token, second, "Ancora", plucks(), ["pizzicati di nuovo"])
        await rendered(page, token, close)
        detail = (await page.get(f"/api/rounds/{second}")).json()
        (only,) = detail["drafts"]
        assert only["status"] == "proposed"
        # Diversa was proposed, never chosen: Bordone is still the closest song made.
        assert only["nearest_title"] == "Bordone"
