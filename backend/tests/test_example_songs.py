"""The songs piezo comes with (patches/songs): each one lasts what it promises, warns about
nothing, sounds like a finished mix and lands on its cues; the MCP tools and the page copy them."""

import numpy as np
import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.library.factory import factory_voices
from app.mcp.song_tools import onsets_of
from app.render.engine import RENDER_SAMPLE_RATE as RATE
from app.render.features import measure
from app.render.loudness import balance_warnings, band_shares, loudness_lufs
from app.songs.cues import CueSheetInput, onset_check
from app.songs.examples import ExampleSong, example_songs
from app.songs.instrument import arrangement_warnings
from app.songs.mixing import frames_of
from scripts.render_examples import mix
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.test_auth import log_in
from tests.test_mcp_tools import sessions

__all__ = ["sessions"]  # fixture

EXAMPLES = list(example_songs().values())


@pytest.mark.parametrize("example", EXAMPLES, ids=lambda e: e.id)
def test_an_example_is_written_to_be_read(example: ExampleSong) -> None:
    ranges = {
        v.id: (v.low, v.high)
        for v in factory_voices().values()
        if v.low is not None and v.high is not None
    }
    assert arrangement_warnings(example.song, ranges) == []
    assert set(example.description) == {"en", "it"}
    assert example.use in ("video", "loop")
    if example.use == "video":
        assert example.song.length_s is not None and example.cues
    else:
        # A loop lasts whole bars, or it would stumble when it starts over.
        assert example.song.length_beats is not None
        assert example.song.length_beats % example.song.meter.bar_beats() == 0


@pytest.mark.parametrize("example", EXAMPLES, ids=lambda e: e.id)
def test_an_example_sounds_finished(example: ExampleSong) -> None:
    left, right = mix(example)
    target = example.song.loudness_target
    lufs = loudness_lufs(left, right, RATE)
    assert target is not None and lufs is not None and abs(lufs - target) < 1.0
    assert max(np.abs(left).max(), np.abs(right).max()) < 1.0
    assert balance_warnings(band_shares(left, right, RATE), lufs, target) == []

    def level(start_s: float, end_s: float) -> float:
        heard = (left + right)[frames_of(max(start_s, 0.0), RATE) : frames_of(end_s, RATE)]
        return float(20 * np.log10(np.sqrt(np.mean(np.square(heard))) + 1e-9))

    if example.use == "loop":
        # The end runs into the start without a hole.
        end = example.song.duration_s()
        assert abs(level(end - 1, end) - level(0, 1)) < 6
    if example.cues:
        # What it says of itself is what render_song would say: every accent has its onset.
        cues = CueSheetInput.model_validate({"length_s": 60, "cues": list(example.cues)})
        onsets = onsets_of({"features": measure(left, right, RATE)})
        checked = onset_check(cues.sheet(), onsets)
        assert checked["accents_within"], checked
    # Something happens on every cue after the opening: the level moves by at least 2 dB.
    for cue in example.cues[1:]:
        at = cue["time_s"]
        moved = abs(level(at, at + 0.5) - level(at - 0.5, at))
        assert moved > 2, (cue["label"], moved)


async def test_an_example_is_read_and_copied(sessions: async_sessionmaker[AsyncSession]) -> None:
    async with mcp_app(sessions) as app, browser(app) as page:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        failed, listed = await call_tool(page, token, "list_example_songs", {})
        assert not failed, listed
        assert [e["example_id"] for e in listed["examples"]] == [e.id for e in EXAMPLES]
        first = EXAMPLES[0]
        failed, read = await call_tool(page, token, "get_example_song", {"example_id": first.id})
        assert not failed and read["cues"]["cues"][1]["label"] == "drop"
        # A loop goes with no picture.
        loop = next(e for e in EXAMPLES if e.use == "loop")
        assert (await call_tool(page, token, "get_example_song", {"example_id": loop.id}))[1][
            "cues"
        ] is None

        # Both halves go back in as they came out: the cues find the song's own tempo, and the
        # arguments make the very same song.
        failed, fits = await call_tool(page, token, "fit_tempo", {"cues": read["cues"]})
        assert not failed and fits["duration_s"] == 30, fits
        assert fits["tempos"][0]["worst_ms"] == 0
        failed, made = await call_tool(page, token, "create_song", read["create_song"])
        assert not failed and "warnings" not in made, made
        failed, copied = await call_tool(page, token, "copy_example_song", {"example_id": first.id})
        assert not failed and copied["title"] == first.title, copied
        await log_in(page, user.email)
        documents = [
            (await page.get(f"/api/songs/{song['song_id']}/document")).json()["document"]
            for song in (made, copied)
        ]
        assert documents[0] == documents[1]
        failed, missing = await call_tool(page, token, "get_example_song", {"example_id": "nope"})
        assert failed and "see list_example_songs" in missing

        shown = (await page.get("/api/songs/examples")).json()
        assert [e["id"] for e in shown] == [e.id for e in EXAMPLES]
        assert shown[0]["duration_s"] == 30 and shown[0]["description"]["it"]
        origin = {"Origin": "http://localhost:4690"}
        taken = await page.post(f"/api/songs/examples/{first.id}", json={}, headers=origin)
        assert taken.status_code == 201 and taken.json()["document"] == documents[0], taken.text
        gone = await page.post("/api/songs/examples/nope", json={}, headers=origin)
        assert gone.status_code == 404
