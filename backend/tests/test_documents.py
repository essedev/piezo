"""The live patch as a document, end to end: the /api/live endpoints, the library, the demos and
the messages the pages receive, on real Postgres with a real socket (rows committed for real).
"""

import uuid
from collections.abc import Callable
from typing import Any

from fastapi import FastAPI
from httpx import AsyncClient
from httpx_ws import AsyncWebSocketSession
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.engine.catalog import get_catalog
from app.library.demos import get_demos
from app.moments.service import create_moment
from app.patch.models import LivePatch, PatchChange
from app.patch.schema import Patch
from app.users.models import User
from tests.moment_support import played_patch
from tests.test_live_socket import (
    base_patch,
    browser,
    cutoff,
    initialized,
    log_in,
    make_app,
    receive,
    sessions,
    socket,
    user,
)

__all__ = ["make_app", "sessions", "user"]  # fixtures

type Message = dict[str, Any]


async def save_as(client: AsyncClient, name: str) -> Message:
    response = await client.post("/api/live/save-as", json={"name": name})
    assert response.status_code == 200, response.text
    body: Message = response.json()
    return body


async def document(client: AsyncClient) -> Message:
    response = await client.get("/api/live/document")
    assert response.status_code == 200, response.text
    body: Message = response.json()
    return body


async def edit(ws: AsyncWebSocketSession, value: float) -> Message:
    """A knob turned in the page; returns the change it gets back."""
    await ws.send_json(cutoff(value))
    message = await receive(ws)
    assert message["type"] == "change", message
    return message


async def test_document_lifecycle(make_app: Callable[..., FastAPI], user: User) -> None:
    app = make_app()
    async with browser(app) as client:
        await log_in(client, user)
        # No live patch yet: untitled and clean.
        assert await document(client) == {"id": None, "name": None, "dirty": False, "version": 0}
        async with socket(client) as ws:
            snapshot = await initialized(ws)
            assert snapshot["document"] == {"id": None, "name": None, "dirty": False}
            change = await edit(ws, 700)
            assert change["document"] == {"id": None, "name": None, "dirty": True}

            # Save is for a document: an untitled patch needs save as.
            refused = await client.post("/api/live/save", json={})
            assert refused.status_code == 409
            assert "Salva come" in refused.json()["detail"]
            assert (await receive(ws))["type"] == "document"  # nothing changed, said again

            saved = await save_as(client, "  Il mio   basso ")
            assert (saved["name"], saved["dirty"], saved["version"]) == ("Il mio basso", False, 1)
            message = await receive(ws)
            assert message == {
                "type": "document",
                "version": 1,
                "document": {"id": saved["id"], "name": "Il mio basso", "dirty": False},
            }
            row = (await client.get(f"/api/patches/{saved['id']}")).json()
            assert row["parent_id"] is None and row["graph"]["modules"]

            # An edit makes it dirty; save overwrites the same document.
            assert (await edit(ws, 900))["document"]["dirty"] is True
            again = await client.post("/api/live/save", json={})
            assert again.status_code == 200
            assert again.json() == {
                "id": saved["id"],
                "name": "Il mio basso",
                "dirty": False,
                "version": 2,
            }
            assert (await receive(ws))["document"]["dirty"] is False
            row_after = (await client.get(f"/api/patches/{saved['id']}")).json()
            assert row_after["updated_at"] > row["updated_at"]
            cutoffs = [
                m["params"]["cutoff"]
                for m in row_after["graph"]["modules"]
                if m["id"] == "prisma-1"
            ]
            assert cutoffs == [900]

            # Save as a variant: a child of the document, which it now edits.
            variant = await save_as(client, "Variante")
            await receive(ws)
            child = (await client.get(f"/api/patches/{variant['id']}")).json()
            assert child["parent_id"] == saved["id"]
            assert (await document(client))["id"] == variant["id"]

            # Undo back to the saved content of the document is clean again.
            assert (await edit(ws, 1200))["document"]["dirty"] is True
            await ws.send_json({"type": "undo"})
            undone = await receive(ws)
            assert undone["kind"] == "undo"
            assert undone["document"] == {"id": variant["id"], "name": "Variante", "dirty": False}


async def test_open_new_and_unsaved_changes(make_app: Callable[..., FastAPI], user: User) -> None:
    app = make_app()
    async with browser(app) as client:
        await log_in(client, user)
        async with socket(client) as ws:
            await initialized(ws)
            saved = await save_as(client, "Prima")
            await receive(ws)
            demo = get_demos()[1]

            # Clean: opening a demo replaces the patch, untitled with the demo's title.
            opened = await client.post("/api/live/open", json={"demo_id": demo.id})
            assert opened.status_code == 200, opened.text
            assert opened.json() == {
                "id": None,
                "name": demo.title.it,
                "dirty": False,
                "version": 1,
            }
            change = await receive(ws)
            assert change["ops"][0]["op"] == "replace_patch"
            assert change["document"] == {"id": None, "name": demo.title.it, "dirty": False}
            types = [m["type"] for m in change["ops"][0]["patch"]["modules"]]
            assert types == demo.module_types()

            # Dirty: open is refused until the page says to discard.
            await edit(ws, 500)
            refused = await client.post("/api/live/open", json={"patch_id": saved["id"]})
            assert refused.status_code == 409
            assert refused.json()["document"] == {"id": None, "name": demo.title.it, "dirty": True}
            forced = await client.post(
                "/api/live/open", json={"patch_id": saved["id"], "discard_unsaved": True}
            )
            assert forced.json() == {
                "id": saved["id"],
                "name": "Prima",
                "dirty": False,
                "version": 3,
            }
            assert (await receive(ws))["document"]["id"] == saved["id"]

            # Undo of the open brings back the untitled, unsaved patch with its title; redo the
            # document.
            await ws.send_json({"type": "undo"})
            assert (await receive(ws))["document"] == {
                "id": None,
                "name": demo.title.it,
                "dirty": True,
            }
            await ws.send_json({"type": "redo"})
            assert (await receive(ws))["document"] == {
                "id": saved["id"],
                "name": "Prima",
                "dirty": False,
            }

            # New: an empty untitled patch, without a title.
            new = await client.post("/api/live/new", json={})
            assert new.json()["id"] is None and new.json()["dirty"] is False
            assert new.json()["name"] is None
            empty = await receive(ws)
            assert empty["ops"][0]["patch"]["modules"] == []

            # Unknown sources and malformed bodies.
            for body, code in [
                ({"demo_id": "nessuna"}, 404),
                ({"patch_id": "00000000-0000-0000-0000-000000000000"}, 404),
                ({}, 422),
                ({"demo_id": demo.id, "patch_id": saved["id"]}, 422),
                ({"demo_id": demo.id, "extra": 1}, 422),
            ]:
                response = await client.post("/api/live/open", json=body)
                assert response.status_code == code, (body, response.text)


async def test_an_untitled_patch_from_a_demo_keeps_its_title(
    make_app: Callable[..., FastAPI], user: User, sessions: async_sessionmaker[AsyncSession]
) -> None:
    app = make_app()
    async with browser(app) as client:
        await log_in(client, user)
        async with socket(client) as ws:
            await initialized(ws)
            demo = get_demos()[0]
            started = await client.post("/api/live/new", json={"demo_id": demo.id})
            assert started.json()["name"] == demo.title.it
            await receive(ws)
            await edit(ws, 700)
            assert await document(client) == {
                "id": None,
                "name": demo.title.it,
                "dirty": True,
                "version": 2,
            }
            # Saving gives the patch a document: its name replaces the title.
            saved = await save_as(client, "Mia versione")
            assert (saved["name"], saved["dirty"]) == ("Mia versione", False)
            assert (await receive(ws))["document"]["name"] == "Mia versione"
            async with sessions() as session:
                live = await session.scalar(select(LivePatch).where(LivePatch.user_id == user.id))
                assert live is not None and live.title is None

            # Undo across the open goes back to the patch before it, untitled and nameless;
            # redo to the demo with its title, unsaved because its content is saved nowhere.
            await ws.send_json({"type": "undo"})
            await receive(ws)
            await ws.send_json({"type": "undo"})
            assert (await receive(ws))["document"]["name"] is None
            await ws.send_json({"type": "redo"})
            assert (await receive(ws))["document"] == {
                "id": None,
                "name": demo.title.it,
                "dirty": False,
            }


async def test_opening_the_patch_of_a_moment(
    make_app: Callable[..., FastAPI], user: User, sessions: async_sessionmaker[AsyncSession]
) -> None:
    catalog = get_catalog()
    async with sessions() as session:
        moments = []
        for title in ("Alba lenta", None):
            moments.append(
                await create_moment(
                    session,
                    user.id,
                    patch=Patch.model_validate(played_patch(catalog)),
                    patch_id=None,
                    notes=[],
                    duration_s=1.0,
                    tempo_bpm=None,
                    title=title,
                )
            )
        await session.commit()
    titled, untitled = moments
    app = make_app()
    async with browser(app) as client:
        await log_in(client, user)
        async with socket(client) as ws:
            await initialized(ws)
            opened = await client.post("/api/live/open", json={"moment_id": str(titled.id)})
            assert opened.status_code == 200, opened.text
            assert (opened.json()["id"], opened.json()["name"]) == (None, "Alba lenta")
            change = await receive(ws)
            assert change["ops"][0]["patch"] == titled.patch
            assert change["document"] == {"id": None, "name": "Alba lenta", "dirty": False}

            again = await client.post("/api/live/open", json={"moment_id": str(untitled.id)})
            day = untitled.created_at.strftime("%d/%m/%Y")
            assert again.json()["name"] == f"Momento del {day}"
            await receive(ws)
            await ws.send_json({"type": "undo"})
            assert (await receive(ws))["document"]["name"] == "Alba lenta"

            missing = await client.post("/api/live/open", json={"moment_id": str(uuid.uuid4())})
            assert missing.status_code == 404 and missing.json()["detail"] == "momento non trovato"
            both = {"moment_id": str(titled.id), "demo_id": "x"}
            assert (await client.post("/api/live/open", json=both)).status_code == 422


async def test_renaming_and_deleting_the_open_document(
    make_app: Callable[..., FastAPI], user: User, sessions: async_sessionmaker[AsyncSession]
) -> None:
    app = make_app()
    async with browser(app) as client:
        await log_in(client, user)
        async with socket(client) as ws:
            await initialized(ws)
            saved = await save_as(client, "Prima")
            await receive(ws)
            other = await client.post("/api/patches", json={"name": "Altra", "graph": base_patch()})
            # Another patch: no message to the pages.
            await client.patch(f"/api/patches/{other.json()['id']}", json={"name": "Altra 2"})
            renamed = await client.patch(f"/api/patches/{saved['id']}", json={"name": "Nuovo"})
            assert renamed.status_code == 200
            message = await receive(ws)
            assert message["type"] == "document" and message["document"]["name"] == "Nuovo"

            deleted = await client.request("DELETE", f"/api/patches/{saved['id']}", json={})
            assert deleted.status_code == 204
            message = await receive(ws)
            assert message["document"] == {"id": None, "name": None, "dirty": True}
        async with sessions() as session:
            live = await session.scalar(select(LivePatch).where(LivePatch.user_id == user.id))
            assert live is not None
            assert (live.document_id, live.saved_version) == (None, None)


async def test_duplicate_and_list_order(make_app: Callable[..., FastAPI], user: User) -> None:
    app = make_app()
    async with browser(app) as client:
        await log_in(client, user)
        first = (
            await client.post("/api/patches", json={"name": "A", "graph": base_patch()})
        ).json()
        await client.post("/api/patches", json={"name": "B", "graph": base_patch()})
        copy = await client.post(f"/api/patches/{first['id']}/duplicate", json={})
        assert copy.status_code == 201
        assert (copy.json()["name"], copy.json()["parent_id"]) == ("A (copia)", first["id"])
        assert copy.json()["graph"] == first["graph"]
        named = await client.post(f"/api/patches/{first['id']}/duplicate", json={"name": " C "})
        assert named.json()["name"] == "C"
        missing = await client.post(
            "/api/patches/00000000-0000-0000-0000-000000000000/duplicate", json={}
        )
        assert missing.status_code == 404
        # The last saved first: renaming A brings it to the top.
        await client.patch(f"/api/patches/{first['id']}", json={"name": "A2"})
        names = [p["name"] for p in (await client.get("/api/patches")).json()]
        assert names == ["A2", "C", "A (copia)", "B"]


async def test_demos_list(make_app: Callable[..., FastAPI], user: User) -> None:
    app = make_app()
    async with browser(app) as client:
        assert (await client.get("/api/demos")).status_code == 401
        await log_in(client, user)
        demos = (await client.get("/api/demos")).json()
        assert demos[0]["id"] == "primo-giro"
        assert [d["id"] for d in demos] == [d.id for d in get_demos()]
        assert all(d["module_types"] for d in demos)
        # Both languages at once: the page switches without asking again.
        for demo in demos:
            assert demo["title"].keys() == demo["description"].keys() == {"en", "it"}
            assert all(demo["title"].values())
            assert all(len(text) > 20 for text in demo["description"].values())
        assert demos[0]["title"] == {"en": "First loop", "it": "Primo giro"}


async def test_footprints_and_presence_and_arrange(
    make_app: Callable[..., FastAPI], user: User, sessions: async_sessionmaker[AsyncSession]
) -> None:
    app = make_app()
    async with browser(app) as client:
        await log_in(client, user)
        assert (await client.get("/api/live/footprints")).json() == {"modules": {}}
        async with socket(client) as ws:
            snapshot = await initialized(ws)
            shapes = (await client.get("/api/live/footprints")).json()["modules"]
            assert set(shapes) == {m["id"] for m in snapshot["patch"]["modules"]}
            assert shapes["cristallo-1"]["width"] == 256
            assert shapes["altoparlante-1"]["inputs"]["left"] == {"x": 39, "y": 169.5}

            # Presence is remembered in memory, never answered.
            await ws.send_json({"type": "presence", "audio": True, "notes": [64, 60, 60]})
            hub = app.state.live_hub
            await ws.send_json({"type": "presence", "audio": True, "notes": [60, 64]})
            await ws.send_json({"type": "arrange", "id": "a1"})
            arranged = await receive(ws)  # the first message back: presence had no answer
            (page,) = hub.connections(user.id)
            assert (page.audio, page.notes) == (True, (60, 64))
            assert arranged["type"] == "change" and arranged["id"] == "a1"
            assert {op["op"] for op in arranged["ops"]} == {"move_module"}
            # Arranged already, and a resend of the same id: refused, the latter in silence.
            await ws.send_json({"type": "arrange", "id": "a2"})
            assert await receive(ws) == {
                "type": "reject",
                "id": "a2",
                "error": "i moduli sono già in ordine",
                "version": 1,
            }
            await ws.send_json({"type": "arrange", "id": "a1"})
            assert (await receive(ws))["error"] is None
            # One undo puts every module back.
            await ws.send_json({"type": "undo"})
            undone = await receive(ws)
            assert undone["kind"] == "undo"
            for bad in (
                {"type": "presence", "audio": True, "notes": [128]},
                {"type": "presence", "audio": "yes", "notes": []},
            ):
                await ws.send_json(bad)
                assert (await receive(ws))["error"] == "messaggio non valido"
        async with sessions() as session:
            rows = await session.scalars(
                select(PatchChange)
                .join(LivePatch, LivePatch.id == PatchChange.live_patch_id)
                .where(LivePatch.user_id == user.id)
                .order_by(PatchChange.version)
            )
            changes = list(rows)
            assert [c.request_id for c in changes] == ["a1", None]
            final = await session.scalar(select(LivePatch).where(LivePatch.user_id == user.id))
            assert final is not None
            assert final.patch["layout"] == snapshot["patch"]["layout"]
