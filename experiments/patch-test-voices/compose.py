"""Wave 2 proof (docs/features/subpatch.md, docs/features/scenes.md): a techno song, "Patch
Test, Berlin minimal", written again with voices and scenes, next to the same song as it is in
production.

The production song (read through the MCP server, read only, on 3/12/2026) is six tracks of
flat patches and four hand-written curves. Here each track's sound becomes a voice of the
library (a saved patch with Inlets, an Outlet and a few exposed knobs), each track's patch is
a keyboard, an instance of its voice and the speaker, and the curves become scene events. Both
versions are rendered with the browser's engine; the tracks without scenes must be identical
bit for bit, the two with scenes close bar by bar. The mixes go to out/ for listening.

Runs the piezo backend in process on the dev database (Postgres up, migrated), logs in as a
local account without its password and goes through the real OAuth flow. From backend/:

    PYTHONPATH=. uv run python ../experiments/patch-test-voices/compose.py [email]

The voices show in the page under "Voice from the library…" for that account (default
demo@piezo.local), the two songs among its songs.
"""

import asyncio
import json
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
TEMPO = 128.0
LENGTH = 124.0


def m(i: str, t: str, **p: float) -> dict[str, Any]:
    return {"id": i, "type": t, "params": p}


def c(a: str, b: str, amount: float | None = None) -> dict[str, Any]:
    (fm, fp), (tm, tp) = a.split("."), b.split(".")
    cable: dict[str, Any] = {"from": {"module": fm, "port": fp}, "to": {"module": tm, "port": tp}}
    if amount is not None:
        cable["amount"] = amount
    return cable


def jack(i: str, kind: str, label: str) -> dict[str, Any]:
    return {"id": i, "type": kind, "params": {}, "label": label}


def knob(
    i: str,
    label: str,
    module: str,
    param: str,
    low: float,
    high: float,
    at: float,
    scale: str = "linear",
) -> dict[str, Any]:
    """An exposed knob over the whole range it gives its target: the knob's value is the
    target's value, so a default equal to the module's value keeps the sound as it was."""
    return {
        "id": i,
        "label": label,
        "min": low,
        "max": high,
        "default": at,
        "scale": scale,
        "targets": [{"module": module, "param": param, "min": low, "max": high}],
    }


# Each sound of the song, as in production: its modules and cables but the keyboard and the
# speaker, which inlets ("gate", "altezza", "forza") and the outlet "uscita" stand for.
SOUNDS: dict[str, dict[str, Any]] = {
    "lead": {
        "name": "Lead minimal",
        "modules": [
            m("pendolo-2", "clock", bpm=128, division=4),
            m("pendolo-3", "clock", bpm=128, division=1),
            m(
                "carillon-1",
                "sequencer",
                on1=1,
                on2=1,
                on3=1,
                on4=0,
                on5=1,
                on6=1,
                on7=1,
                on8=1,
                note1=-12,
                note2=0,
                note3=-12,
                note4=-9,
                note5=-12,
                note6=3,
                note7=-2,
                note8=-12,
                length=8,
            ),
            m("ingranaggio-2", "divider", ratio=16),
            m(
                "carillon-2",
                "sequencer",
                on1=1,
                on2=1,
                on3=1,
                on4=1,
                on5=1,
                on6=1,
                on7=1,
                on8=1,
                note1=0,
                note2=0,
                note3=5,
                note4=3,
                note5=0,
                note6=0,
                note7=0,
                note8=0,
                length=4,
            ),
            m("ingranaggio-1", "divider", ratio=32),
            m("marea-1", "lfo", rate=0.066, seed=1, shape=0, amount=0.35),
            m("marea-2", "lfo", rate=0.1, seed=7, shape=1, amount=0.4),
            m("cristallo-1", "osc", tune=-12, drift=0.05, level=0.8, shape=0.35),
            m("respiro-1", "env", decay=0.08, attack=0.0112, release=0.08, sustain=0),
            m("prisma-1", "ladder", cutoff=1200, cv_amount=4.2, resonance=0.5),
            m("valvola-1", "vca", gain=0.57),
            m("valle-1", "delay", mix=0.3, time=0.3516, tone=2000, feedback=0.45),
            m("grotta-1", "reverb", mix=0.2, damp=0.7, size=1.2, decay=2.5),
            m("abaco-1", "math", scale=1, offset=1),
            m("valvola-7", "vca", gain=1),
        ],
        "cables": [
            c("pendolo-2.tick", "carillon-1.clock"),
            c("carillon-1.pitch", "cristallo-1.pitch"),
            c("carillon-1.gate", "respiro-1.gate"),
            c("pendolo-3.tick", "ingranaggio-2.clock"),
            c("ingranaggio-2.out", "carillon-2.clock"),
            c("carillon-2.pitch", "cristallo-1.pitch"),
            c("pendolo-3.tick", "ingranaggio-1.clock"),
            c("ingranaggio-1.out", "marea-1.reset"),
            c("marea-1.out", "prisma-1.cutoff_cv"),
            c("marea-2.out", "cristallo-1.shape_cv"),
            c("cristallo-1.out", "prisma-1.in"),
            c("respiro-1.out", "prisma-1.cutoff_cv"),
            c("prisma-1.out", "valvola-1.in"),
            c("respiro-1.out", "valvola-1.cv"),
            c("valvola-1.out", "valle-1.in"),
            c("valle-1.out", "grotta-1.in"),
            c("grotta-1.left", "valvola-7.in"),
            c("abaco-1.out", "valvola-7.cv"),
        ],
        "out": "valvola-7.out",
        "inputs": {},
        "knobs": [
            knob("filtro", "Filtro", "prisma-1", "cutoff", 180, 1200, 1200, "log"),
            knob("volume", "Volume", "valvola-7", "gain", 0, 1, 1),
        ],
    },
    "riser": {
        "name": "Riser di rumore",
        "modules": [
            m("vento-1", "noise", seed=7, color=0, level=0.8),
            m("lente-2", "svf", cutoff=500, cv_amount=0, resonance=0.5),
            m("abaco-1", "math", scale=1, offset=1),
            m("valvola-4", "vca", gain=0),
        ],
        "cables": [
            c("vento-1.out", "lente-2.in"),
            c("lente-2.bandpass", "valvola-4.in"),
            c("abaco-1.out", "valvola-4.cv"),
        ],
        "out": "valvola-4.out",
        "inputs": {},
        "knobs": [
            knob("apertura", "Apertura", "lente-2", "cutoff", 500, 6500, 500, "log"),
            knob("livello", "Livello", "valvola-4", "gain", 0, 0.3, 0),
        ],
    },
    "crash": {
        "name": "Crash di rumore",
        "modules": [
            m("vento-1", "noise", seed=7, color=0, level=0.8),
            m("lente-3", "svf", cutoff=6000, cv_amount=0, resonance=0.1),
            m("respiro-5", "env", decay=1.2, attack=0.001, release=1.0, sustain=0),
            m("valvola-5", "vca", gain=0.8),
        ],
        "cables": [
            c("vento-1.out", "lente-3.in"),
            c("lente-3.highpass", "valvola-5.in"),
            c("respiro-5.out", "valvola-5.cv"),
        ],
        "out": "valvola-5.out",
        "inputs": {"gate": ["respiro-5.gate"]},
        "knobs": [],
    },
    "piano": {
        "name": "Piano FM",
        "voices": 2,
        "modules": [
            m("orbita-1", "fm", tune=0, index=0.8, level=0.8, ratio=1, feedback=0),
            m("respiro-6", "env", decay=0.5, attack=0.002, release=0.3, sustain=0),
            m("valvola-8", "vca", gain=0.4),
            m("valle-1", "delay", mix=0.3, time=0.3516, tone=2000, feedback=0.45),
            m("grotta-1", "reverb", mix=0.2, damp=0.7, size=1.2, decay=2.5),
        ],
        "cables": [
            c("respiro-6.out", "orbita-1.index", 0.12),
            c("orbita-1.out", "valvola-8.in"),
            c("respiro-6.out", "valvola-8.cv"),
            c("valvola-8.out", "valle-1.in"),
            c("valle-1.out", "grotta-1.in"),
        ],
        "out": "grotta-1.left",
        "inputs": {"altezza": ["orbita-1.pitch"], "gate": ["respiro-6.gate"]},
        "knobs": [],
    },
    "kick": {
        "name": "Cassa minimal",
        "modules": [
            m("respiro-3", "env", decay=0.06, attack=0.00458, release=0.019, sustain=0),
            m("leva-2", "attenuverter", shift=0, amount=2),
            m("leva-1", "attenuverter", shift=-5, amount=1),
            m("cristallo-2", "osc", tune=-24, drift=0, level=0.7751, shape=0),
            m("respiro-2", "env", decay=0.25, attack=0.00398, release=0.0188, sustain=0),
            m("dado-1", "random", seed=3, amount=0.15, quantize=0),
            m("prisma-2", "ladder", cutoff=140, cv_amount=2.4342, resonance=0.1337),
            m("valvola-2", "vca", gain=0.735),
            m("valvola-6", "vca", gain=1.6),
        ],
        "cables": [
            c("respiro-3.out", "leva-2.in"),
            c("leva-2.out", "cristallo-2.pitch"),
            c("leva-1.out", "cristallo-2.pitch"),
            c("cristallo-2.out", "prisma-2.in"),
            c("respiro-2.out", "prisma-2.cutoff_cv"),
            c("dado-1.out", "prisma-2.cutoff_cv"),
            c("prisma-2.out", "valvola-2.in"),
            c("respiro-2.out", "valvola-2.cv"),
            c("valvola-2.out", "valvola-6.in"),
        ],
        "out": "valvola-6.out",
        "inputs": {
            "gate": ["respiro-2.gate", "respiro-3.gate", "dado-1.clock"],
            "forza": ["valvola-6.cv"],
        },
        "knobs": [knob("taglio", "Taglio", "prisma-2", "cutoff", 60, 400, 140, "log")],
    },
    "hat": {
        "name": "Piatto minimal",
        "modules": [
            m("tamburo-1", "drum", seed=11, tone=1, tune=0, decay=0.15, level=1, noise=1, sweep=0),
            m("dado-2", "random", seed=21, amount=0.3, quantize=0),
            m("lente-1", "svf", cutoff=6800, cv_amount=1, resonance=0.15),
            m("prisma-3", "ladder", cutoff=13000, cv_amount=0, resonance=0),
            m("respiro-4", "env", decay=0.02, attack=0.001, release=0.05, sustain=1),
            m("valvola-3", "vca", gain=2),
        ],
        "cables": [
            c("tamburo-1.out", "lente-1.in"),
            c("dado-2.out", "lente-1.cutoff_cv"),
            c("lente-1.highpass", "prisma-3.in"),
            c("prisma-3.out", "valvola-3.in"),
            c("respiro-4.out", "valvola-3.cv"),
        ],
        "out": "valvola-3.out",
        "inputs": {"gate": ["tamburo-1.gate", "respiro-4.gate", "dado-2.clock"]},
        "knobs": [knob("brillo", "Brillo", "lente-1", "cutoff", 3000, 12000, 6800, "log")],
    },
}

# What each keyboard port feeds, by inlet.
KEYBOARD_PORT = {"gate": "gate", "altezza": "pitch", "forza": "velocity"}


def flat_patch(key: str) -> dict[str, Any]:
    """The track's patch as in production: the sound with its keyboard and speaker."""
    s = SOUNDS[key]
    modules = [*s["modules"], m("altoparlante-1", "output", volume=0.6)]
    cables = [*s["cables"], c(s["out"], "altoparlante-1.left")]
    if s["inputs"]:
        modules.insert(0, m("tastiera-1", "keyboard", voices=s.get("voices", 1)))
        for inlet, targets in s["inputs"].items():
            cables += [c(f"tastiera-1.{KEYBOARD_PORT[inlet]}", t) for t in targets]
    return {"modules": modules, "cables": cables}


def voice_patch(key: str) -> dict[str, Any]:
    """The sound as a voice: an Inlet for each keyboard signal it hears, an Outlet."""
    s = SOUNDS[key]
    labels = {"gate": "Gate", "altezza": "Altezza", "forza": "Forza"}
    modules = [jack(i, "inlet", labels[i]) for i in s["inputs"]]
    modules += [*s["modules"], jack("uscita", "outlet", "Uscita")]
    cables = [c(f"{inlet}.out", t) for inlet, targets in s["inputs"].items() for t in targets]
    cables += [*s["cables"], c(s["out"], "uscita.in")]
    patch: dict[str, Any] = {"modules": modules, "cables": cables}
    if s["knobs"]:
        patch["macros"] = s["knobs"]
    return patch


def played_voice(
    key: str, definition_id: str, definition: dict[str, Any], knobs: dict[str, float] | None = None
) -> dict[str, Any]:
    """A track's patch with the voice: keyboard, instance, speaker."""
    s = SOUNDS[key]
    instance = f"{definition_id}-1"
    modules = [
        {"id": instance, "type": f"sub:{definition_id}", "params": knobs or {}},
        m("altoparlante-1", "output", volume=0.6),
    ]
    cables = [c(f"{instance}.uscita", "altoparlante-1.left")]
    if s["inputs"]:
        modules.insert(0, m("tastiera-1", "keyboard", voices=s.get("voices", 1)))
        cables += [c(f"tastiera-1.{KEYBOARD_PORT[i]}", f"{instance}.{i}") for i in s["inputs"]]
    return {"modules": modules, "cables": cables, "definitions": {definition_id: definition}}


def notes(
    start: float, length: float, items: list[tuple[float, int, float, float]]
) -> dict[str, Any]:
    return {
        "start_beat": start,
        "length_beats": length,
        "notes": [
            {"beat": b, "note": n, "velocity": v, "length_beats": ln} for b, n, v, ln in items
        ],
    }


KICK = [(b, 48, 1.0 if b < 16 or b >= 64 else 0.75 if b < 32 else 0.5, 0.5) for b in range(96)]
HAT = [(float(b), 60, 0.8, 0.5) for b in range(8)]
HAT += [(b + 0.5, 60, 0.8, 0.5) for b in [*range(16, 32), *range(80, 112)]]
PIANO = [
    (o + bar * 4, n, 0.8, 0.125)
    for bar in range(8)
    for o, n in zip(
        (0, 1.5, 3, 3.5), (51, 54, 58, 56) if bar < 2 else (48, 51, 55, 53), strict=True
    )
]
CLIPS = {
    "kick": [notes(24, 96, KICK)],
    "hat": [notes(8, 112, HAT)],
    "piano": [notes(56, 32, PIANO)],
    "crash": [notes(24, 68, [(0, 60, 1.0, 0.5), (64, 60, 1.0, 0.5)])],
}
NAMES = {
    "lead": "Lead",
    "riser": "Riser",
    "crash": "Crash",
    "piano": "Piano",
    "kick": "Kick",
    "hat": "Piatto",
}


def points(*pairs: tuple[float, float]) -> list[dict[str, float]]:
    return [{"beat": b, "value": v} for b, v in pairs]


# The production curves, as written by hand.
CURVES = {
    "lead": [
        {
            "module": "valvola-7",
            "param": "gain",
            "points": points(
                (0, 1),
                (16, 1),
                (16, 0),
                (24, 0),
                (24, 1),
                (40, 1),
                (40, 0),
                (88, 0),
                (88, 1),
                (120, 1),
                (124, 0),
            ),
        },
        {
            "module": "prisma-1",
            "param": "cutoff",
            "points": points((0, 180), (6, 300), (10, 500), (14, 850), (16, 1200)),
        },
    ],
    "riser": [
        {
            "module": "lente-2",
            "param": "cutoff",
            "points": points(
                (0, 500),
                (8, 1000),
                (12, 2200),
                (16, 6500),
                (16, 500),
                (80, 500),
                (84, 1200),
                (86, 2600),
                (88, 6500),
                (88, 500),
            ),
        },
        {
            "module": "valvola-4",
            "param": "gain",
            "points": points((0, 0), (16, 0.3), (16, 0), (80, 0), (88, 0.3), (88, 0)),
        },
    ],
}

# The same moves as scenes of the track's patch and events: the instance is "<voice>-1".
SCENES = {
    "lead": (
        {"filtro": 180.0},
        {
            "aperta": {"name": "Aperta", "values": {"filtro": 1200.0, "volume": 1.0}},
            "muta": {"name": "Muta", "values": {"volume": 0.0}},
            "suona": {"name": "Suona", "values": {"volume": 1.0}},
        },
        [
            (0, "aperta", 16),
            (16, "muta", 0),
            (24, "suona", 0),
            (40, "muta", 0),
            (88, "suona", 0),
            (120, "muta", 4),
        ],
    ),
    "riser": (
        {},
        {
            "sale": {"name": "Sale", "values": {"apertura": 6500.0, "livello": 0.3}},
            "giu": {"name": "Giù", "values": {"apertura": 500.0, "livello": 0.0}},
        },
        [(0, "sale", 16), (16, "giu", 0), (80, "sale", 8), (88, "giu", 0)],
    ),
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

        # The voices: saved once, found again by name on the next run.
        known = {v["name"]: v["id"] for v in (await tool("list_voices", {}))["voices"]}
        voices: dict[str, dict[str, Any]] = {}
        for key, s in SOUNDS.items():
            voice_id = known.get(s["name"])
            if voice_id is None:
                saved = await tool("save_patch", {"name": s["name"], "patch": voice_patch(key)})
                voice_id = saved["patch_id"]
            voices[key] = await tool("get_voice", {"voice_id": voice_id})

        flat_tracks, voice_tracks = [], []
        for key in SOUNDS:
            base = {"id": key, "name": NAMES[key], "clips": CLIPS.get(key, [])}
            flat_tracks.append(
                {**base, "patch": flat_patch(key), "automation": CURVES.get(key, [])}
            )
            got = voices[key]
            if key in SCENES:
                start, scenes, events = SCENES[key]
                instance = f"{got['definition_id']}-1"
                patch = played_voice(key, got["definition_id"], got["definition"], start)
                patch["scenes"] = {
                    sid: {
                        "name": sc["name"],
                        "values": {f"{instance}.{k}": v for k, v in sc["values"].items()},
                    }
                    for sid, sc in scenes.items()
                }
                scene_events = [
                    {"beat": b, "scene": sid, "morph_beats": mb} for b, sid, mb in events
                ]
                voice_tracks.append({**base, "patch": patch, "scenes": scene_events})
            else:
                patch = played_voice(key, got["definition_id"], got["definition"])
                voice_tracks.append({**base, "patch": patch})

        report: dict[str, Any] = {
            "curve_points": sum(len(cv["points"]) for cvs in CURVES.values() for cv in cvs),
            "scene_events": sum(len(s[2]) for s in SCENES.values()),
            "flat_modules": sum(len(flat_patch(k)["modules"]) for k in SOUNDS),
            "voice_track_modules": sum(len(t["patch"]["modules"]) for t in voice_tracks),
        }
        rendered = {}
        for name, tracks in (("originale", flat_tracks), ("con-voci", voice_tracks)):
            made = await tool(
                "create_song",
                {
                    "title": f"Patch Test, Berlin minimal ({name})",
                    "tempo_bpm": TEMPO,
                    "length_beats": LENGTH,
                    "tracks": tracks,
                },
            )
            done = await tool(
                "render_song", {"song_id": made["song_id"], "wait_s": 50, "stems": False}
            )
            while done["status"] in ("queued", "rendering"):
                done = await tool("get_song_render", {"render_id": done["render_id"], "wait_s": 50})
            if done["status"] != "done":
                raise SystemExit(f"{name}: {done}")
            flac = await client.get(done["mix"]["audio"]["url"].removeprefix(ISSUER))
            OUT.mkdir(exist_ok=True)
            (OUT / f"{name}.flac").write_bytes(flac.content)
            rendered[name] = done

        a, b = rendered["originale"], rendered["con-voci"]
        tracks_a = {t["id"]: t for t in a["tracks"]}
        report["identical_tracks"] = sorted(
            t["id"]
            for t in b["tracks"]
            if t["samples_sha256"] == tracks_a[t["id"]]["samples_sha256"]
        )
        report["bars_db_apart"] = {
            t["id"]: max(
                (
                    abs(x - y)
                    for x, y in zip(t["levels_dbfs"], tracks_a[t["id"]]["levels_dbfs"], strict=True)
                    if x is not None and y is not None
                ),
                default=0.0,
            )
            for t in b["tracks"]
        }
        print(json.dumps(report, indent=2))
        (OUT / "report.json").write_text(json.dumps(report, indent=2) + "\n")


if __name__ == "__main__":
    asyncio.run(main(sys.argv[1] if len(sys.argv) > 1 else "demo@piezo.local"))
