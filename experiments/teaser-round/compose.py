"""Wave 1 proof (docs/features/drafts.md): an MCP client composes a video's teaser as a round of
three drafts on its cue sheet, renders them, reads back accents and novelty, and writes each mix
to out/ for the comparison with the track the video was made with.

Runs the piezo backend in process on the dev database (Postgres up, migrated, CLAP installed),
logs in as a local account without its password (a web session made by the backend), goes
through the real OAuth flow and calls the MCP tools. Reads the cue sheet and the kit of the
first teaser from a checkout of Motio, the video tool, which the environment variable MOTIO
points to. From backend/:

    PYTHONPATH=. uv run python ../experiments/teaser-round/compose.py [email]

The round shows in the page under Drafts for that account (default demo@piezo.local).
"""

import asyncio
import json
import math
import os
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

MOTIO = Path(os.environ.get("MOTIO", Path.home() / "Development/Projects/motio")) / "promo/music"
OUT = Path(__file__).parent / "out"
KIT = {
    n: json.loads((MOTIO / "piezo/patches" / f"{n}.json").read_text())
    for n in ("kick", "hat", "clap", "snare", "bass")
}
CUES = json.loads((MOTIO / "teaser-cues.json").read_text())
FPS = CUES["fps"]
T = {c["label"]: c["frame"] / FPS for c in CUES["cues"]}
TOTAL = CUES["frames"] / FPS


def sound(patch: dict[str, Any]) -> dict[str, Any]:
    return {"modules": patch["modules"], "cables": patch["cables"]}


def m(i: str, t: str, **p: float) -> dict[str, Any]:
    return {"id": i, "type": t, "params": p}


def c(a: str, b: str, amount: float | None = None) -> dict[str, Any]:
    (fm, fp), (tm, tp) = a.split("."), b.split(".")
    cable: dict[str, Any] = {"from": {"module": fm, "port": fp}, "to": {"module": tm, "port": tp}}
    if amount is not None:
        cable["amount"] = amount
    return cable


def stab(cutoff: float, echo_s: float) -> dict[str, Any]:
    """Dub chord: two detuned saws per voice into a plucked ladder, a dark echo, a room."""
    return {
        "modules": [
            m("tastiera-1", "keyboard", voices=4),
            m("cristallo-1", "osc", shape=0.0, level=0.45, drift=0.1),
            m("cristallo-2", "osc", tune=0.08, shape=0.35, level=0.45, drift=0.1),
            m("prisma-1", "ladder", cutoff=cutoff, resonance=0.28, cv_amount=2.2),
            m("respiro-1", "env", attack=0.002, decay=0.16, sustain=0.0, release=0.1),
            m("respiro-2", "env", attack=0.003, decay=0.28, sustain=0.0, release=0.12),
            m("valvola-1", "vca", gain=1.0),
            m("valvola-2", "vca", gain=1.0),
            m("valle-1", "delay", time=echo_s, feedback=0.55, tone=1600, mix=0.42),
            m("grotta-1", "reverb", decay=4.5, size=1.6, damp=0.65, mix=0.28),
            m("altoparlante-1", "output", volume=0.8),
        ],
        "cables": [
            c("tastiera-1.pitch", "cristallo-1.pitch"),
            c("tastiera-1.pitch", "cristallo-2.pitch"),
            c("cristallo-1.out", "prisma-1.in"),
            c("cristallo-2.out", "prisma-1.in"),
            c("tastiera-1.gate", "respiro-1.gate"),
            c("respiro-1.out", "prisma-1.cutoff_cv"),
            c("tastiera-1.gate", "respiro-2.gate"),
            c("prisma-1.out", "valvola-1.in"),
            c("respiro-2.out", "valvola-1.cv"),
            c("valvola-1.out", "valvola-2.in"),
            c("tastiera-1.velocity", "valvola-2.cv"),
            c("valvola-2.out", "valle-1.in"),
            c("valle-1.out", "grotta-1.in"),
            c("grotta-1.left", "altoparlante-1.left"),
            c("grotta-1.right", "altoparlante-1.right"),
        ],
    }


def sub() -> dict[str, Any]:
    """A sine sub bass with a short pluck of FM on the attack."""
    return {
        "modules": [
            m("tastiera-1", "keyboard", voices=1),
            m("orbita-1", "fm", ratio=1, index=0.6, level=0.9),
            m("respiro-1", "env", attack=0.004, decay=0.35, sustain=0.7, release=0.12),
            m("valvola-1", "vca", gain=1.0),
            m("valvola-2", "vca", gain=1.0),
            m("altoparlante-1", "output", volume=0.85),
        ],
        "cables": [
            c("tastiera-1.pitch", "orbita-1.pitch"),
            c("tastiera-1.gate", "respiro-1.gate"),
            c("orbita-1.out", "valvola-1.in"),
            c("respiro-1.out", "valvola-1.cv"),
            c("valvola-1.out", "valvola-2.in"),
            c("tastiera-1.velocity", "valvola-2.cv"),
            c("valvola-2.out", "altoparlante-1.left"),
        ],
    }


def drone() -> dict[str, Any]:
    """Two detuned saws held under a dark ladder, a slow swell, a long cave."""
    return {
        "modules": [
            m("tastiera-1", "keyboard", voices=2),
            m("cristallo-1", "osc", shape=0.0, level=0.5, drift=0.3),
            m("cristallo-2", "osc", tune=-0.12, shape=0.0, level=0.5, drift=0.3),
            m("prisma-1", "ladder", cutoff=220, resonance=0.35, cv_amount=0),
            m("respiro-1", "env", attack=1.2, decay=1.0, sustain=1.0, release=2.5),
            m("valvola-1", "vca", gain=1.0),
            m("grotta-1", "reverb", decay=8, size=2.2, damp=0.7, mix=0.35),
            m("altoparlante-1", "output", volume=0.8),
        ],
        "cables": [
            c("tastiera-1.pitch", "cristallo-1.pitch"),
            c("tastiera-1.pitch", "cristallo-2.pitch"),
            c("cristallo-1.out", "prisma-1.in"),
            c("cristallo-2.out", "prisma-1.in"),
            c("tastiera-1.gate", "respiro-1.gate"),
            c("prisma-1.out", "valvola-1.in"),
            c("respiro-1.out", "valvola-1.cv"),
            c("valvola-1.out", "grotta-1.in"),
            c("grotta-1.left", "altoparlante-1.left"),
            c("grotta-1.right", "altoparlante-1.right"),
        ],
    }


def tom() -> dict[str, Any]:
    """A low tom with a long fall: the hits of the dark draft."""
    return {
        "modules": [
            m("tastiera-1", "keyboard", voices=1),
            m("tamburo-1", "drum", tune=-31, decay=0.9, sweep=0.6, noise=0.08, tone=0.2, level=1),
            m("fornace-1", "drive", drive=9, tone=4000, mix=0.5, level=0.9),
            m("valvola-1", "vca", gain=1.0),
            m("grotta-1", "reverb", decay=3, size=1.4, damp=0.6, mix=0.18),
            m("altoparlante-1", "output", volume=0.9),
        ],
        "cables": [
            c("tastiera-1.gate", "tamburo-1.gate"),
            c("tamburo-1.out", "fornace-1.in"),
            c("fornace-1.out", "valvola-1.in"),
            c("tastiera-1.velocity", "valvola-1.cv"),
            c("valvola-1.out", "grotta-1.in"),
            c("grotta-1.left", "altoparlante-1.left"),
            c("grotta-1.right", "altoparlante-1.right"),
        ],
    }


def fm_pad() -> dict[str, Any]:
    """A soft FM pad, minor voicings: the only harmony of the dark draft."""
    return {
        "modules": [
            m("tastiera-1", "keyboard", voices=4),
            m("orbita-1", "fm", ratio=1, index=1.1, feedback=0.08, level=0.5),
            m("prisma-1", "ladder", cutoff=1300, resonance=0.15, cv_amount=0),
            m("respiro-1", "env", attack=0.9, decay=0.6, sustain=0.8, release=2.2),
            m("valvola-1", "vca", gain=1.0),
            m("grotta-1", "reverb", decay=7, size=2, damp=0.6, mix=0.4),
            m("altoparlante-1", "output", volume=0.8),
        ],
        "cables": [
            c("tastiera-1.pitch", "orbita-1.pitch"),
            c("orbita-1.out", "prisma-1.in"),
            c("tastiera-1.gate", "respiro-1.gate"),
            c("prisma-1.out", "valvola-1.in"),
            c("respiro-1.out", "valvola-1.cv"),
            c("valvola-1.out", "grotta-1.in"),
            c("grotta-1.left", "altoparlante-1.left"),
            c("grotta-1.right", "altoparlante-1.right"),
        ],
    }


def organ() -> dict[str, Any]:
    """Drawbar-ish organ: two FM sines, a short envelope, a wide chorus, a small room."""
    return {
        "modules": [
            m("tastiera-1", "keyboard", voices=4),
            m("orbita-1", "fm", ratio=1, index=0.7, level=0.45),
            m("orbita-2", "fm", ratio=2, index=0.25, level=0.25),
            m("respiro-1", "env", attack=0.006, decay=0.35, sustain=0.45, release=0.18),
            m("valvola-1", "vca", gain=1.0),
            m("valvola-2", "vca", gain=1.0),
            m("stormo-1", "chorus", rate=0.9, depth=0.55, delay=9, mix=0.5),
            m("grotta-1", "reverb", decay=2.2, size=1.1, damp=0.5, mix=0.2),
            m("altoparlante-1", "output", volume=0.8),
        ],
        "cables": [
            c("tastiera-1.pitch", "orbita-1.pitch"),
            c("tastiera-1.pitch", "orbita-2.pitch"),
            c("orbita-1.out", "valvola-1.in"),
            c("orbita-2.out", "valvola-1.in"),
            c("tastiera-1.gate", "respiro-1.gate"),
            c("respiro-1.out", "valvola-1.cv"),
            c("valvola-1.out", "valvola-2.in"),
            c("tastiera-1.velocity", "valvola-2.cv"),
            c("valvola-2.out", "stormo-1.in"),
            c("stormo-1.left", "grotta-1.in"),
            c("grotta-1.left", "altoparlante-1.left"),
            c("grotta-1.right", "altoparlante-1.right"),
        ],
    }


class Grid:
    """Beats at a tempo, with the phase that puts the speed cut on a beat."""

    def __init__(self, bpm: float) -> None:
        self.bpm = bpm
        speed = self.b(T["speed"])
        self.phase = speed - math.floor(speed)

    def b(self, seconds: float) -> float:
        return seconds * self.bpm / 60.0

    def beats(self, start_s: float, end_s: float, step: float = 1.0, at: float = 0.0):
        """Grid positions (in beats) from start_s to before end_s, every step, offset `at`."""
        k = math.ceil((self.b(start_s) - self.phase - at) / step - 1e-9)
        while True:
            beat = self.phase + at + k * step
            if beat >= self.b(end_s) - 1e-9:
                return
            yield beat
            k += 1


def note(beat: float, pitch: int, vel: float, length: float) -> dict[str, Any]:
    return {"beat": round(beat, 4), "note": pitch, "velocity": vel, "length_beats": length}


def one_clip(notes: list[dict[str, Any]], length: float) -> list[dict[str, Any]]:
    return [{"start_beat": 0, "length_beats": length, "notes": notes}]


def chord(beat: float, pitches: list[int], vel: float, length: float) -> list[dict[str, Any]]:
    return [note(beat, p, vel, length) for p in pitches]


def dub_minimal() -> dict[str, Any]:
    g = Grid(60 * 14 / (T["end"] - T["speed"]))  # fourteen beats from speed to end: 121.2
    L = g.b(TOTAL)
    end = g.b(T["end"])
    speed = g.b(T["speed"])
    kick, hat, stabs, bass = [], [], [], []
    for b in g.beats(T["code"], T["end"]):
        if speed - 1 <= b < speed or end - 2 <= b:
            continue  # a beat of air before the speed cut, two before the end
        kick.append(note(b, 36, 1.0 if abs(b - speed) < 1e-6 else 0.85, 0.25))
    for b in g.beats(T["reasons"], T["end"], at=0.5):
        if end - 2 <= b:
            continue
        hat.append(note(b + 0.03, 62, 0.55 + 0.25 * (round(b - g.phase) % 2), 0.1))
    dm = [50, 53, 57, 60]  # Dm7 voiced low
    for b in g.beats(T["pitch"], T["end"], step=4, at=1.5):
        if end - 2 <= b:
            continue
        stabs += chord(b, dm if b < speed else [50, 53, 57, 60, 64], 0.7, 0.2)
    stabs += chord(g.b(T["mark"]), [50, 57, 60, 65], 0.9, 0.5)
    stabs += chord(end, [38, 50, 57, 60, 64], 1.0, 2.0)
    for b in g.beats(T["code"], T["end"], step=2):
        if speed - 1 <= b < speed or end - 2 <= b:
            continue
        bass.append(note(b + 0.75, 38 if b < speed else 41, 0.9, 0.5))
    bass += [note(g.b(T["mark"]), 38, 0.8, 1.5), note(end, 26, 1.0, 3)]
    kick.append(note(end, 36, 1.0, 0.5))
    curve = [
        {"beat": 0, "value": 380},
        {"beat": speed - 0.01, "value": 900},
        {"beat": speed, "value": 2400},
        {"beat": end, "value": 1500},
        {"beat": end + 3, "value": 500},
    ]
    return {
        "title": "Teaser, dub minimal",
        "tempo_bpm": round(g.bpm, 3),
        "length_beats": TOTAL * round(g.bpm, 3) / 60,
        "commitments": [
            "dub techno minimale in re minore a 121,2 BPM",
            "un solo accordo di settima che rimbalza nell'eco, il filtro che si apre al taglio",
            "niente melodia, niente risalite: gli accenti sono un colpo di cassa e l'accordo",
            "charleston in levare spostati di 30 ms: non tutto sulla griglia",
        ],
        "tracks": [
            {
                "id": "cassa",
                "name": "Cassa",
                "patch": sound(KIT["kick"]),
                "gain_db": -4,
                "clips": one_clip(kick, L),
            },
            {
                "id": "charleston",
                "name": "Charleston",
                "patch": sound(KIT["hat"]),
                "gain_db": -12,
                "pan": 0.2,
                "clips": one_clip(hat, L),
            },
            {
                "id": "accordo",
                "name": "Accordo",
                "patch": stab(600, 60 / g.bpm * 0.75),
                "gain_db": -9,
                "clips": one_clip(stabs, L),
                "automation": [{"module": "prisma-1", "param": "cutoff", "points": curve}],
            },
            {
                "id": "basso",
                "name": "Basso",
                "patch": sub(),
                "gain_db": -8,
                "clips": one_clip(bass, L),
            },
        ],
    }


def dark_pulse() -> dict[str, Any]:
    g = Grid(60 * 10 / (T["end"] - T["speed"]))  # ten beats: 86.5, a half-time pulse
    L = g.b(TOTAL)
    end = g.b(T["end"])
    speed = g.b(T["speed"])
    ticks, toms, pad = [], [], []
    for b in g.beats(T["code"], T["end"], step=0.5):
        if end - 1 <= b:
            continue
        accent = (round((b - g.phase) * 2) % 3) == 0  # a 3 against 4 lilt
        ticks.append(note(b + (0.02 if not accent else 0), 64, 0.75 if accent else 0.35, 0.1))
    for b in g.beats(T["reasons"], T["end"], step=4):
        if b < end - 1:
            toms.append(note(b, 40, 0.55, 0.5))
    toms += [note(g.b(T["mark"]), 40, 1.0, 1), note(speed, 40, 1.0, 1), note(end, 40, 1.0, 2)]
    held = [note(0.0, 26, 0.9, round(end + 0.5, 3)), note(0.0, 33, 0.7, round(end + 0.5, 3))]
    pad += chord(speed, [50, 53, 58], 0.7, round(end - speed - 0.2, 3))  # Bb over D: Bb/D
    pad += chord(end, [50, 53, 57, 64], 0.8, 4)  # Dm add9
    curve = [
        {"beat": 0, "value": 160},
        {"beat": g.b(T["reasons"]), "value": 320},
        {"beat": speed, "value": 900},
        {"beat": end, "value": 260},
    ]
    return {
        "title": "Teaser, pulsazione scura",
        "tempo_bpm": round(g.bpm, 3),
        "length_beats": TOTAL * round(g.bpm, 3) / 60,
        "commitments": [
            "colonna sonora scura a 86,5 BPM, senza cassa in quattro",
            "un bordone di re che si apre fino al taglio della velocità e si richiude",
            "tick di rumore con un accento ogni tre: un tre contro quattro",
            "gli accenti sono un tom basso; l'unica armonia entra al taglio",
        ],
        "tracks": [
            {
                "id": "bordone",
                "name": "Bordone",
                "patch": drone(),
                "gain_db": -6,
                "clips": one_clip(held, L),
                "automation": [{"module": "prisma-1", "param": "cutoff", "points": curve}],
            },
            {
                "id": "tick",
                "name": "Tick",
                "patch": sound(KIT["hat"]),
                "gain_db": -14,
                "pan": -0.15,
                "clips": one_clip(ticks, L),
            },
            {"id": "tom", "name": "Tom", "patch": tom(), "gain_db": -5, "clips": one_clip(toms, L)},
            {
                "id": "pad",
                "name": "Pad",
                "patch": fm_pad(),
                "gain_db": -10,
                "clips": one_clip(pad, L),
            },
        ],
    }


def two_step() -> dict[str, Any]:
    g = Grid(60 * 15 / (T["end"] - T["speed"]))  # fifteen beats: 129.8
    L = g.b(TOTAL)
    end = g.b(T["end"])
    speed = g.b(T["speed"])
    kick, clap, hat, keys, bass = [], [], [], [], []
    for bar in g.beats(T["code"], T["end"], step=4):
        for off, vel in ((0, 0.95), (2.5, 0.8)):
            b = bar + off
            if b < end - 2 and not (speed - 1 <= b < speed):
                kick.append(note(b, 36, vel, 0.25))
        for off in (1, 3):
            b = bar + off
            if b < end - 2 and not (speed - 1 <= b < speed):
                clap.append(note(b, 60, 0.8, 0.2))
    for b in g.beats(T["reasons"], T["end"], step=0.25):
        if b >= end - 2:
            continue
        sixteenth = round((b - g.phase) * 4) % 4
        shuffle = 0.05 if sixteenth in (1, 3) else 0.0  # about 60% swing on the sixteenths
        vel = (0.7, 0.3, 0.5, 0.35)[sixteenth]
        hat.append(note(b + shuffle, 62, vel, 0.08))
    voicings = [
        [53, 56, 60, 63, 67],
        [49, 53, 56, 60, 63],
        [46, 49, 53, 56, 60],
        [48, 52, 55, 58, 63],
    ]
    roots = [29, 25, 34, 24]  # Fm9, Dbmaj9, Bbm9, C7#9
    for i, bar in enumerate(g.beats(T["pitch"], T["end"], step=4)):
        v = voicings[i % 4]
        for off in (0.5, 2.75):
            b = bar + off
            if b < end - 2:
                keys += chord(b, v, 0.6, 0.6)
        if bar >= g.b(T["code"]):
            for off, length in ((0, 0.75), (1.5, 0.5), (2.75, 1)):
                b = bar + off
                if b < end - 2 and not (speed - 1 <= b < speed):
                    bass.append(note(b, roots[i % 4], 0.9, length))
    keys += chord(g.b(T["mark"]), [53, 56, 60, 63, 67], 0.9, 1.5)
    keys += chord(end, [41, 53, 56, 60, 63, 67], 0.95, 4)
    kick += [note(speed, 36, 1.0, 0.3), note(end, 36, 1.0, 0.5)]
    clap.append(note(speed, 60, 1.0, 0.3))
    bass += [note(end, 17, 1.0, 3)]
    return {
        "title": "Teaser, 2-step",
        "tempo_bpm": round(g.bpm, 3),
        "length_beats": TOTAL * round(g.bpm, 3) / 60,
        "commitments": [
            "UK garage 2-step a 129,8 BPM, sedicesimi in shuffle",
            "organo sulle sincopi, accordi di nona: Fa minore, Re bemolle, Si bemolle minore",
            "basso sincopato che segue le radici, cassa sull'uno e sul tre e mezzo",
            "gli accenti: cassa e clap insieme al taglio, l'accordo pieno alla fine",
        ],
        "tracks": [
            {
                "id": "cassa",
                "name": "Cassa",
                "patch": sound(KIT["kick"]),
                "gain_db": -5,
                "clips": one_clip(kick, L),
            },
            {
                "id": "clap",
                "name": "Clap",
                "patch": sound(KIT["clap"]),
                "gain_db": -9,
                "clips": one_clip(clap, L),
            },
            {
                "id": "charleston",
                "name": "Charleston",
                "patch": sound(KIT["hat"]),
                "gain_db": -14,
                "pan": 0.15,
                "clips": one_clip(hat, L),
            },
            {
                "id": "organo",
                "name": "Organo",
                "patch": organ(),
                "gain_db": -11,
                "clips": one_clip(keys, L),
            },
            {
                "id": "basso",
                "name": "Basso",
                "patch": sound(KIT["bass"]),
                "gain_db": -8,
                "clips": one_clip(bass, L),
            },
        ],
    }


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

        opened = await tool(
            "start_round",
            {
                "title": "Teaser di Motio",
                "intent": "La musica del teaser di Motio, 21,8 s (654 fotogrammi a 30 fps): un "
                "accento sul marchio, sul taglio della velocità e sulla carta finale. Deve reggere "
                "il confronto con la versione filter house del generatore di Motio.",
                "avoid": [
                    "niente campanelli",
                    "niente arpeggi pizzicati con eco",
                    "non la palette maggiore e brillante",
                    "niente riser o colpo su ogni taglio",
                    "non tutto sulla griglia",
                ],
                "cues": CUES,
            },
        )
        round_id = opened["round_id"]
        fit = await tool("fit_tempo", {"round_id": round_id, "low_bpm": 80, "high_bpm": 135})
        print("fit_tempo:", json.dumps(fit["tempos"][:3]))
        for make in (dub_minimal, dark_pulse, two_step):
            spec = make()
            made = await tool(
                "create_song",
                {
                    "title": spec["title"],
                    "tempo_bpm": spec["tempo_bpm"],
                    "length_beats": spec["length_beats"],
                    "tracks": spec["tracks"],
                    "round_id": round_id,
                    "commitments": spec["commitments"],
                },
            )
            done = await tool("render_song", {"song_id": made["song_id"], "wait_s": 50})
            while done["status"] in ("queued", "rendering"):
                done = await tool("get_song_render", {"render_id": done["render_id"], "wait_s": 50})
            print(spec["title"], done["status"], done.get("error"))
            if done["status"] == "done":
                print("  ", done["mix"]["hearing"][:2])
                flac = await client.get(done["mix"]["audio"]["url"].removeprefix(ISSUER))
                OUT.mkdir(exist_ok=True)
                name = re.sub(r"[^a-z0-9]+", "-", spec["title"].lower()).strip("-")
                (OUT / f"{name}.flac").write_bytes(flac.content)
        seen = await tool("get_round", {"round_id": round_id})
        for d in seen["drafts"]:
            check = (d["render"] or {}).get("cue_check") or {}
            print(
                d["title"],
                d["status"],
                "novelty",
                d["novelty"],
                "accents",
                check.get("accents_within"),
                check.get("worst_accent_ms"),
            )
            for cue in check.get("cues", []):
                if cue["kind"] == "accent":
                    print("    ", cue["label"], cue["offset_ms"])
        print("round", round_id)


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "demo@piezo.local"))
