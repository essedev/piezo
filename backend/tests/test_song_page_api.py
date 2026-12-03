"""The song document as the page edits it (P5), on real Postgres: start a song, read it whole,
save it over with the version it read, a conflict when it changed, every problem when invalid."""

from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.test_auth import log_in
from tests.test_mcp_tools import sessions
from tests.test_songs import clip, patch_json

__all__ = ["sessions"]  # fixture


async def test_the_page_starts_reads_and_saves_a_song(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as page:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        await log_in(page, user.email)
        made = await page.post("/api/songs", json={"title": "  A mano  "})
        assert made.status_code == 201, made.text
        song = made.json()
        assert song["title"] == "A mano" and song["version"] == 1
        assert song["document"]["tracks"] == [] and song["document"]["tempo_bpm"] == 120

        document = {
            **song["document"],
            "tempo_bpm": 126,
            "tracks": [
                {
                    "id": "basso",
                    "name": "Basso",
                    "patch": patch_json(),
                    "clips": [clip(0, [(0, 36, 1)])],
                }
            ],
        }
        saved = await page.put(
            f"/api/songs/{song['id']}/document",
            json={"document": document, "expected_version": 1, "title": "A mano, 126"},
        )
        assert saved.status_code == 200, saved.text
        assert saved.json()["version"] == 2 and saved.json()["title"] == "A mano, 126"
        read = (await page.get(f"/api/songs/{song['id']}/document")).json()
        assert read["version"] == 2 and read["document"]["tempo_bpm"] == 126
        # The patch comes back whole, in the current schema, every parameter written.
        track = read["document"]["tracks"][0]
        assert track["patch"]["schema_version"] == 4 and track["clips"][0]["notes"][0]["note"] == 36
        # Written as every patch is: a cable into an input has no amount, not a null one.
        assert all("amount" not in c for c in track["patch"]["cables"])

        # An agent changes it meanwhile: the page's save of version 2 is refused.
        failed, _ = await call_tool(
            page, token, "update_song", {"song_id": song["id"], "tempo_bpm": 90}
        )
        assert not failed
        stale = await page.put(
            f"/api/songs/{song['id']}/document",
            json={"document": document, "expected_version": 2},
        )
        assert stale.status_code == 409 and "ricaricalo" in stale.json()["detail"]

        broken = {**document, "tracks": [{**document["tracks"][0], "id": "Basso Grande"}]}
        invalid = await page.put(
            f"/api/songs/{song['id']}/document",
            json={"document": broken, "expected_version": 3},
        )
        assert invalid.status_code == 422 and "id non valido" in invalid.json()["detail"]
        shape = await page.put(
            f"/api/songs/{song['id']}/document",
            json={"document": {**document, "tempo_bpm": "presto"}, "expected_version": 3},
        )
        assert shape.status_code == 422 and "tempo_bpm" in shape.json()["detail"]

        other = await page.get("/api/songs/00000000-0000-0000-0000-000000000000/document")
        assert other.status_code == 404
