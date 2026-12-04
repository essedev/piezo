"""The drafts of the teaser round balanced with the measures of a render (docs/features/songs.md
#Equilibrio del mix), as an agent would: a copy of each draft, its tracks' gains moved until the
mix's balance warnings go, then brought to a loudness target. The mixes go to out/ next to the
first ones, as "<draft>-bilanciata.flac", for listening side by side.

The rule is the agent's, written down: a mix with too much bass loses 3 dB on the track that
puts the most energy under 120 Hz; a dull one first opens the filters of its loudest melodic
track by half an octave, then gains 3 dB on the track with the most energy above 500 Hz, if at
least BRIGHT_SHARE of its own energy is there. No track moves more than 9 dB from its gain, ten
turns at most. Gains cannot give a track highs it does not have: raising a dark pad only moves
the weight to the low mids, and a hat is too short to weigh, so opening a filter (the change an
agent would make to the patch) comes first.

Runs the piezo backend in process on the dev database, after compose.py made the round (the
latest "Teaser di Motio" of the account). From backend/:

    PYTHONPATH=. uv run python ../experiments/teaser-round/balance.py [email]
"""

import asyncio
import json
import re
import sys
from datetime import UTC, datetime
from pathlib import Path
from typing import Any

from sqlalchemy import select

from app.auth.deps import COOKIE_NAME
from app.auth.sessions import create_web_session
from app.core.db import get_sessionmaker
from app.main import create_app
from app.mcp.server import running
from app.users.models import User
from tests.mcp_support import browser, call_tool
from tests.oauth_flow import (
    ISSUER,
    authorize,
    consent_request_id,
    exchange,
    new_pkce,
    query,
    register,
)

OUT = Path(__file__).parent / "out"
LOUDNESS_TARGET = -12.0
STEP_DB = 3.0
MOST_MOVED_DB = 9.0
TURNS = 10
FILTERS = ("ladder", "svf", "sallenkey")
OPEN_BY = 2**0.5
BRIGHT_SHARE = 15.0
TRACK_FIELDS = (
    "id",
    "name",
    "patch",
    "gain_db",
    "pan",
    "muted",
    "clips",
    "automation",
    "scenes",
    "level",
)


def energy(track: dict[str, Any], bands: tuple[str, ...]) -> float:
    """How much a track puts in some bands of the mix: its loudness as power, by their share."""
    if track["loudness_lufs"] is None or track["bands"] is None:
        return 0.0
    power = 10 ** (track["loudness_lufs"] / 10)
    return power * sum(track["bands"][b] for b in bands) / 100


def open_filters(tracks: list[dict[str, Any]], measured: dict[str, dict[str, Any]]) -> str | None:
    """Opens by half an octave every filter of the loudest track that is not mostly bass and
    has a filter still under 8 kHz; its id, or None when there is none."""
    candidates = []
    for track in tracks:
        heard = measured[track["id"]]
        if heard["bands"] is None or heard["loudness_lufs"] is None or heard["bands"]["bass"] > 50:
            continue
        filters = [
            m
            for m in track["patch"]["modules"]
            if m["type"] in FILTERS and m["params"]["cutoff"] < 8000
        ]
        if filters:
            candidates.append((heard["loudness_lufs"], track, filters))
    if not candidates:
        return None
    _, track, filters = max(candidates, key=lambda c: c[0])
    for module in filters:
        module["params"]["cutoff"] = min(18000.0, round(module["params"]["cutoff"] * OPEN_BY))
    return str(track["id"])


async def main(email: str) -> None:
    sessions = get_sessionmaker()
    app = create_app()
    async with running(app), browser(app) as client:
        async with sessions() as session, session.begin():
            user = await session.scalar(select(User).where(User.email == email))
            assert user is not None, email
            cookie = await create_web_session(session, user.id, datetime.now(UTC))
        client.cookies.set(COOKIE_NAME, cookie)
        client_id = await register(client)
        pkce = new_pkce()
        request_id = consent_request_id(await authorize(client, client_id, pkce))
        approved = await client.post(
            f"/api/oauth/requests/{request_id}/approve",
            json={"scopes": ["patch:read", "patch:write"]},
        )
        assert approved.status_code == 200, approved.text
        code = query(approved.json()["redirect_to"])["code"]
        token = (await exchange(client, client_id, code, pkce)).json()["access_token"]

        async def tool(name: str, args: dict[str, Any]) -> Any:
            failed, data = await call_tool(client, token, name, args)
            if failed:
                raise SystemExit(f"{name}: {data}")
            return data

        async def rendered(song_id: str) -> dict[str, Any]:
            done = await tool("render_song", {"song_id": song_id, "wait_s": 50})
            while done["status"] in ("queued", "rendering"):
                done = await tool("get_song_render", {"render_id": done["render_id"], "wait_s": 50})
            if done["status"] != "done":
                raise SystemExit(f"render failed: {done}")
            data: dict[str, Any] = done
            return data

        rounds = (await tool("list_rounds", {}))["rounds"]
        teaser = next(r for r in rounds if r["title"] == "Teaser di Motio")
        drafts = (await tool("get_round", {"round_id": teaser["round_id"]}))["drafts"]
        report: list[dict[str, Any]] = []
        # A run replaces the copies of the previous one.
        for song in (await tool("list_songs", {}))["songs"]:
            if song["title"].endswith("(bilanciata)"):
                await tool("delete_song", {"song_id": song["song_id"]})
        for draft in drafts:
            if draft["status"] == "discarded":
                continue
            original = await tool(
                "get_song", {"song_id": draft["song_id"], "include_patches": True}
            )
            document = original["document"]
            tracks = [{k: t[k] for k in TRACK_FIELDS if k in t} for t in document["tracks"]]
            copy = await tool(
                "create_song",
                {
                    "title": f"{draft['title']} (bilanciata)",
                    "tempo_bpm": document["tempo_bpm"],
                    "meter": document["meter"],
                    "length_beats": document["length_beats"],
                    "tracks": tracks,
                },
            )
            song_id = copy["song_id"]
            done = await rendered(song_id)
            before = {
                "loudness_lufs": done["mix"]["loudness_lufs"],
                "bands": done["mix"]["bands"],
                "warnings": [w["code"] for w in done["mix"]["balance"]],
            }
            gains = {t["id"]: t["gain_db"] for t in tracks}
            first = dict(gains)
            moves: list[str] = []
            for _ in range(TURNS):
                codes = {w["code"] for w in done["mix"]["balance"]}
                by_id = {t["id"]: t for t in done["tracks"]}
                change: tuple[str, float] | None = None
                if "bass_heavy" in codes:
                    # Only the tracks that are mostly bass: lowering a chord makes it darker.
                    lowerable = [
                        t
                        for t in by_id.values()
                        if gains[t["id"]] > first[t["id"]] - MOST_MOVED_DB
                        and t["bands"] is not None
                        and t["bands"]["bass"] > 50
                    ]
                    if lowerable:
                        heavy = max(lowerable, key=lambda t: energy(t, ("bass",)))
                        change = (heavy["id"], -STEP_DB)
                if change is None and "dark" in codes:
                    # Brighter sound first: more level on a dull track only moves the weight.
                    opened = open_filters(tracks, by_id)
                    if opened is not None:
                        moves.append(f"{opened} filtri +1/2 ottava")
                        track = next(t for t in tracks if t["id"] == opened)
                        await tool(
                            "set_track",
                            {"song_id": song_id, "track": {"id": opened, "patch": track["patch"]}},
                        )
                        done = await rendered(song_id)
                        continue
                    raisable = [
                        t
                        for t in by_id.values()
                        if gains[t["id"]] < first[t["id"]] + MOST_MOVED_DB
                        and t["bands"] is not None
                        and t["bands"]["mid"] + t["bands"]["presence"] + t["bands"]["air"]
                        >= BRIGHT_SHARE
                    ]
                    if raisable:
                        bright = max(raisable, key=lambda t: energy(t, ("mid", "presence", "air")))
                        change = (bright["id"], STEP_DB)
                if change is None:
                    break
                track_id, step = change
                gains[track_id] = max(-60.0, min(12.0, gains[track_id] + step))
                moves.append(f"{track_id} {step:+g} dB")
                await tool(
                    "set_track",
                    {"song_id": song_id, "track": {"id": track_id, "gain_db": gains[track_id]}},
                )
                done = await rendered(song_id)
            await tool("update_song", {"song_id": song_id, "loudness_target": LOUDNESS_TARGET})
            done = await rendered(song_id)
            flac = await client.get(done["mix"]["audio"]["url"].removeprefix(ISSUER))
            OUT.mkdir(exist_ok=True)
            name = re.sub(r"[^a-z0-9]+", "-", draft["title"].lower()).strip("-")
            (OUT / f"{name}-bilanciata.flac").write_bytes(flac.content)
            above = {
                t["id"]: None
                if t["bands"] is None
                else round(t["bands"]["mid"] + t["bands"]["presence"] + t["bands"]["air"], 1)
                for t in done["tracks"]
            }
            report.append(
                {
                    "draft": draft["title"],
                    "tracks_above_500_hz": above,
                    "before": before,
                    "moves": moves,
                    "after": {
                        "loudness_lufs": done["mix"]["loudness_lufs"],
                        "bands": done["mix"]["bands"],
                        "warnings": [w["code"] for w in done["mix"]["balance"]],
                    },
                }
            )
        print(json.dumps(report, indent=2, ensure_ascii=False))
        (OUT / "bilanciamento.json").write_text(
            json.dumps(report, indent=2, ensure_ascii=False) + "\n"
        )


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "demo@piezo.local"))
