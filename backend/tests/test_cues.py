"""The cue sheet of a video (M1, the bridge with a video tool): tempos that put accents on the
beat, the onsets of a render against the cues, and a round on cues whose drafts report how their
accents land (real Postgres, real renders)."""

from itertools import pairwise
from typing import Any

import pytest
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.songs.cues import CueSheet, CueSheetInput, fit_tempo, judged_kind, onset_check
from app.songs.mixing import frames_of
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.test_auth import log_in
from tests.test_drafts import draft
from tests.test_mcp_tools import sessions
from tests.test_song_taste import rendered
from tests.test_songs import bare, clip

__all__ = ["sessions"]  # fixture

# Accents at 0.5, 1.5 and 3 s at 30 fps, and a cut in between.
SHEET: dict[str, Any] = {
    "fps": 30,
    "frames": 120,
    "cues": [
        {"frame": 15, "kind": "accent", "label": "mark"},
        {"frame": 30, "kind": "cut", "label": "scene"},
        {"frame": 45, "kind": "accent", "label": "speed"},
        {"frame": 90, "kind": "accent", "label": "end"},
    ],
}


def test_the_tempo_that_puts_the_accents_on_the_beat() -> None:
    sheet = CueSheet.model_validate(SHEET)
    best, *rest = fit_tempo(sheet, low_bpm=100, high_bpm=140)
    # Half a second is a beat at 120 BPM: the cues fall on beats 1, 2, 3 and 6.
    assert best["tempo_bpm"] == 120.0 and best["worst_ms"] == 0
    assert best["cue_beats"] == [1.0, 2.0, 3.0, 6.0]
    accents = fit_tempo(sheet, low_bpm=100, high_bpm=140, kinds=["accent"])[0]
    assert accents["cue_beats"] == [1.0, 3.0, 6.0]
    # Proposals worth choosing from, not one tempo and its neighbours.
    tempos = sorted(f["tempo_bpm"] for f in (best, *rest))
    assert all(b / a > 1.025 for a, b in pairwise(tempos))
    assert all(r["worst_ms"] >= best["worst_ms"] for r in rest)
    assert best["phase_beats"] == 0
    # On sixteenths more tempos fit; the best is still exact.
    assert fit_tempo(sheet, low_bpm=100, high_bpm=140, subdivision=4)[0]["worst_ms"] == 0
    assert fit_tempo(CueSheet(fps=30, frames=10, cues=[])) == []


def test_the_grid_may_start_off_the_first_beat() -> None:
    # Accents at 0.3, 1.3 and 2.3 s: on the beat at 60 BPM only if the grid moves by 0.3.
    sheet = CueSheet.model_validate(
        {
            "fps": 10,
            "frames": 30,
            "cues": [{"frame": f, "kind": "accent"} for f in (3, 13, 23)],
        }
    )
    shifted = fit_tempo(sheet, low_bpm=59, high_bpm=61)[0]
    assert (shifted["tempo_bpm"], shifted["phase_beats"], shifted["worst_ms"]) == (60.0, 0.3, 0)
    on_zero = fit_tempo(sheet, low_bpm=59, high_bpm=61, free_phase=False)
    assert all(fit["worst_ms"] > 100 for fit in on_zero)


def test_onsets_against_the_cues() -> None:
    sheet = CueSheet.model_validate(SHEET)
    checked = onset_check(sheet, [0.004, 0.51, 1.497, 2.2, 3.02])
    assert checked["tolerance_ms"] == pytest.approx(16.7)
    assert [c["offset_ms"] for c in checked["cues"]] == [10.0, -490.0, -3.0, 20.0]
    # The cut is reported, not judged: the worst accent is the end, 20 ms late.
    assert checked["worst_accent_ms"] == 20.0 and checked["accents_within"] is False
    assert onset_check(sheet, [0.5, 1.5, 3.0], tolerance_ms=25)["accents_within"] is True
    nothing = onset_check(sheet, [])
    assert nothing["accents_within"] is False and nothing["worst_accent_ms"] is None
    with pytest.raises(ValueError, match="past the end"):
        CueSheet.model_validate({**SHEET, "cues": [{"frame": 121, "kind": "accent"}]})


def test_cues_in_seconds_and_a_sheet_of_cuts_alone() -> None:
    cuts = [{"time_s": t, "kind": "cut"} for t in (6, 14, 21)]
    sheet = CueSheetInput.model_validate({"length_s": 24, "cues": cuts}).sheet()
    assert (sheet.duration_s(), [sheet.seconds(c.frame) for c in sheet.cues]) == (24, [6, 14, 21])
    # Without accents the cuts are what the music is judged on.
    assert judged_kind(sheet) == "cut" and fit_tempo(sheet)[0]["worst_ms"] == 0
    checked = onset_check(
        sheet, [6.0, 14.01, 20.8], tracks={"hit": [6.0, 14.01], "bass": [0.0, 6.001]}
    )
    assert [c["tracks"] for c in checked["cues"]] == [["hit", "bass"], ["hit"], []]
    assert checked["accents_within"] is False and checked["worst_accent_ms"] == 200
    # The end of the last cue is the length when none is given.
    assert CueSheetInput.model_validate({"cues": cuts}).sheet().duration_s() == 21
    # A length between two frames stays what it is: the song takes it from here.
    between = CueSheetInput.model_validate({"length_s": 23.976, "cues": cuts}).sheet()
    assert between.duration_s() == pytest.approx(23.976, abs=1e-6)
    # To the sample: 48001 of them, one less a hundredth of a millisecond before.
    short = CueSheetInput.model_validate({"length_s": 1.0000105, "cues": [{"time_s": 0.5}]})
    assert frames_of(round(short.sheet().duration_s(), 9), 48000) == 48001
    instant = CueSheetInput.model_validate({"length_s": 0.02, "cues": [{"time_s": 0.01}]})
    assert instant.sheet().duration_s() == pytest.approx(0.02, abs=1e-9)
    with pytest.raises(ValueError, match="either as length_s or as frames"):
        CueSheetInput.model_validate({"length_s": 24, "frames": 700, "cues": cuts})
    late = [{"time_s": 24.01, "kind": "cut"}]
    with pytest.raises(ValueError, match="past the end"):
        CueSheetInput.model_validate({"length_s": 24, "cues": late})
    for wrong in ([{"kind": "cut"}], [{"time_s": 1, "frame": 30}]):
        with pytest.raises(ValueError, match="either time_s or frame"):
            CueSheetInput.model_validate({"cues": wrong})
    with pytest.raises(ValueError, match="past the end"):
        CueSheetInput.model_validate({"length_s": 5, "cues": cuts})


async def test_a_round_on_cues_reports_how_its_drafts_hit_the_accents(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as page:
        token, user = await access_token(app, sessions, scopes=["patch:write"])
        await log_in(page, user.email)
        failed, opened = await call_tool(
            page,
            token,
            "start_round",
            {"title": "Video", "intent": "tre accenti", "cues": SHEET},
        )
        assert not failed, opened
        round_id = opened["round_id"]
        failed, fit = await call_tool(
            page, token, "fit_tempo", {"round_id": round_id, "low_bpm": 110, "high_bpm": 130}
        )
        assert not failed and fit["tempos"][0]["tempo_bpm"] == 120.0

        # Short plucks exactly on beats 1, 3 and 6 at 120 BPM: on the accents.
        notes = [(float(beat), 60, 0.1) for beat in (1, 3, 6)]
        track = {"id": "colpi", "patch": bare(1.0), "clips": [clip(0, notes, length=8)]}
        hit = await draft(page, token, round_id, "A tempo", track, ["sugli accenti"])
        late = [(beat + 0.25, 60, 0.1) for beat in (1, 3, 6)]
        track_late = {"id": "colpi", "patch": bare(1.0), "clips": [clip(0, late, length=8)]}
        miss = await draft(page, token, round_id, "In ritardo", track_late, ["fuori tempo"])
        done = await rendered(page, token, hit)
        await rendered(page, token, miss)

        failed, seen = await call_tool(page, token, "get_round", {"round_id": round_id})
        assert not failed, seen
        by_title = {d["title"]: d for d in seen["drafts"]}
        on_time = by_title["A tempo"]["render"]["cue_check"]
        assert on_time["accents_within"] is True and on_time["worst_accent_ms"] <= 10
        assert by_title["In ritardo"]["render"]["cue_check"]["accents_within"] is False

        detail = (await page.get(f"/api/rounds/{round_id}")).json()
        verdicts = {d["title"]: d["accents_within"] for d in detail["drafts"]}
        assert verdicts == {"A tempo": True, "In ritardo": False}

        failed, again = await call_tool(
            page,
            token,
            "get_song_render",
            {"render_id": done["render_id"], "cues": SHEET, "wait_s": 0},
        )
        assert not failed and again["cue_check"]["accents_within"] is True
