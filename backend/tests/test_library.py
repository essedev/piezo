"""The saved patches on real Postgres: CRUD, ownership, validation, soft delete and the guards."""

import json
import uuid
from pathlib import Path
from typing import Any

import pytest
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.auth.deps import COOKIE_NAME
from app.core.body_limit import MAX_API_BODY
from app.library import service
from app.patch.models import SavedPatch
from app.patch.schema import PATCH_SCHEMA_VERSION
from tests.test_auth import log_in, new_user

BASE = Path(__file__).resolve().parents[2] / "contracts" / "patches" / "base.json"


def graph() -> dict[str, Any]:
    data: dict[str, Any] = json.loads(BASE.read_text())
    return data


async def logged_in(client: AsyncClient, session: AsyncSession) -> str:
    """A new user, logged in: the client now sends their cookie. Returns the token."""
    user = await new_user(session)
    token = await log_in(client, user.email)
    client.cookies.set(COOKIE_NAME, token)
    return token


def act_as(client: AsyncClient, token: str) -> None:
    client.cookies.clear()
    client.cookies.set(COOKIE_NAME, token)


async def save(client: AsyncClient, name: str = "Patch del 3 nov", **extra: Any) -> dict[str, Any]:
    response = await client.post("/api/patches", json={"name": name, "graph": graph(), **extra})
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


async def test_crud(client: AsyncClient, session: AsyncSession) -> None:
    await logged_in(client, session)
    assert (await client.get("/api/patches")).json() == []

    first = await save(client, "  Prima   patch ")
    assert first["name"] == "Prima patch"  # whitespace collapsed
    assert first["origin"] == "user"
    assert first["parent_id"] is None
    assert first["schema_version"] == PATCH_SCHEMA_VERSION
    assert first["graph"] == graph()
    second = await save(client, "Seconda", parent_id=first["id"])
    assert second["parent_id"] == first["id"]

    listed = (await client.get("/api/patches")).json()
    assert [p["id"] for p in listed] == [second["id"], first["id"]]  # newest first
    assert "graph" not in listed[0]
    assert listed[0]["module_types"] == [m["type"] for m in graph()["modules"]]
    assert set(listed[0]) == {
        "id",
        "name",
        "origin",
        "parent_id",
        "folder_id",
        "created_at",
        "updated_at",
        "module_types",
    }

    one = await client.get(f"/api/patches/{first['id']}")
    assert one.status_code == 200
    assert one.json()["graph"] == graph()

    renamed = await client.patch(f"/api/patches/{first['id']}", json={"name": "Nuovo nome"})
    assert renamed.status_code == 200
    assert renamed.json()["name"] == "Nuovo nome"
    assert renamed.json()["graph"] == graph()  # renaming never touches the graph

    deleted = await client.request(
        "DELETE", f"/api/patches/{first['id']}", headers={"Content-Type": "application/json"}
    )
    assert deleted.status_code == 204
    assert [p["id"] for p in (await client.get("/api/patches")).json()] == [second["id"]]


async def test_a_deleted_patch_is_gone_but_kept(client: AsyncClient, session: AsyncSession) -> None:
    await logged_in(client, session)
    saved = await save(client)
    path = f"/api/patches/{saved['id']}"
    json_header = {"Content-Type": "application/json"}
    assert (await client.request("DELETE", path, headers=json_header)).status_code == 204

    assert (await client.get(path)).status_code == 404
    assert (await client.patch(path, json={"name": "x"})).status_code == 404
    assert (await client.request("DELETE", path, headers=json_header)).status_code == 404
    assert (await client.get("/api/patches")).json() == []
    # Soft delete: the row stays, with its graph.
    row = await session.scalar(select(SavedPatch).where(SavedPatch.id == uuid.UUID(saved["id"])))
    assert row is not None
    await session.refresh(row)
    assert row.deleted_at is not None
    assert row.graph == graph()
    # A deleted patch cannot be the parent of a new one.
    orphan = await client.post(
        "/api/patches", json={"name": "x", "graph": graph(), "parent_id": saved["id"]}
    )
    assert orphan.status_code == 422


async def test_users_only_see_their_own(client: AsyncClient, session: AsyncSession) -> None:
    ada = await logged_in(client, session)
    hers = await save(client, "Di Ada")
    bob = await logged_in(client, session)
    act_as(client, bob)
    path = f"/api/patches/{hers['id']}"

    assert (await client.get("/api/patches")).json() == []
    assert (await client.get(path)).status_code == 404
    assert (await client.patch(path, json={"name": "Mia"})).status_code == 404
    delete = await client.request("DELETE", path, headers={"Content-Type": "application/json"})
    assert delete.status_code == 404
    # Someone else's patch is no parent either: it looks like a missing one.
    stolen = await client.post(
        "/api/patches", json={"name": "x", "graph": graph(), "parent_id": hers["id"]}
    )
    assert stolen.status_code == 422
    assert stolen.json()["detail"] == "la patch di partenza non esiste"

    act_as(client, ada)
    listed = (await client.get("/api/patches")).json()
    assert [(p["id"], p["name"]) for p in listed] == [(hers["id"], "Di Ada")]


async def test_nobody_logged_in_gets_401(client: AsyncClient) -> None:
    assert (await client.get("/api/patches")).status_code == 401
    assert (await client.get(f"/api/patches/{uuid.uuid4()}")).status_code == 401
    response = await client.post("/api/patches", json={"name": "x", "graph": graph()})
    assert response.status_code == 401


async def test_a_v1_graph_is_saved_as_the_current_version(
    client: AsyncClient, session: AsyncSession
) -> None:
    await logged_in(client, session)
    old = {**graph(), "schema_version": 1}
    old["layout"] = {**old["layout"], "cables": {"cristallo-1.out>prisma-1.in": 3}}
    response = await client.post("/api/patches", json={"name": "Vecchia", "graph": old})
    assert response.status_code == 201, response.text
    assert response.json()["schema_version"] == PATCH_SCHEMA_VERSION
    assert response.json()["graph"] == graph()


@pytest.mark.parametrize(
    ("change", "message"),
    [
        (lambda g: g["modules"][1].update(type="theremin"), 'unknown type "theremin"'),
        (lambda g: g["modules"][1]["params"].update(level=7), '"cristallo-1.level" is 7'),
        (lambda g: g["modules"][1]["params"].pop("tune"), 'lacks parameter "tune"'),
        (lambda g: g["layout"]["modules"].pop("prisma-1"), '"prisma-1" has no position'),
        (lambda g: g.update(schema_version=5), "schema_version: Input should be 4"),
        (lambda g: g["modules"][0].pop("type"), "modules.0.type: Field required"),
        (lambda g: g.update(extra=True), "extra: Extra inputs are not permitted"),
    ],
)
async def test_an_invalid_graph_is_refused_with_a_readable_message(
    client: AsyncClient, session: AsyncSession, change: Any, message: str
) -> None:
    await logged_in(client, session)
    bad = graph()
    change(bad)
    response = await client.post("/api/patches", json={"name": "x", "graph": bad})
    assert response.status_code == 422
    detail = response.json()["detail"]
    assert isinstance(detail, str)
    assert detail.startswith("patch non valida: ")
    assert message in detail
    assert (await client.get("/api/patches")).json() == []


@pytest.mark.parametrize(
    ("name", "message"),
    [("   ", "il nome non può essere vuoto"), ("x" * 121, "il nome supera i 120 caratteri")],
)
async def test_names_are_checked(
    client: AsyncClient, session: AsyncSession, name: str, message: str
) -> None:
    await logged_in(client, session)
    created = await client.post("/api/patches", json={"name": name, "graph": graph()})
    assert created.status_code == 422
    assert created.json()["detail"] == message
    saved = await save(client)
    renamed = await client.patch(f"/api/patches/{saved['id']}", json={"name": name})
    assert renamed.status_code == 422
    assert renamed.json()["detail"] == message


async def test_the_library_has_a_cap(
    client: AsyncClient, session: AsyncSession, monkeypatch: pytest.MonkeyPatch
) -> None:
    monkeypatch.setattr(service, "MAX_PATCHES_PER_USER", 2)
    await logged_in(client, session)
    first = await save(client)
    await save(client)
    full = await client.post("/api/patches", json={"name": "x", "graph": graph()})
    assert full.status_code == 409
    # Deleting one makes room again.
    path = f"/api/patches/{first['id']}"
    await client.request("DELETE", path, headers={"Content-Type": "application/json"})
    await save(client)


async def test_writes_need_the_page_origin_and_json(
    client: AsyncClient, session: AsyncSession
) -> None:
    await logged_in(client, session)
    saved = await save(client)
    path = f"/api/patches/{saved['id']}"
    body = {"name": "x", "graph": graph()}

    foreign = {"Origin": "https://evil.example"}
    assert (await client.post("/api/patches", json=body, headers=foreign)).status_code == 403
    assert (await client.patch(path, json={"name": "y"}, headers=foreign)).status_code == 403
    delete_foreign = {**foreign, "Content-Type": "application/json"}
    assert (await client.request("DELETE", path, headers=delete_foreign)).status_code == 403
    # A form post (no JSON) and a delete without the JSON header are refused too.
    form = await client.post("/api/patches", data={"name": "x"})
    assert form.status_code == 403
    assert (await client.delete(path)).status_code == 403

    listed = (await client.get("/api/patches")).json()
    assert [(p["id"], p["name"]) for p in listed] == [(saved["id"], saved["name"])]


async def test_bodies_have_a_size_cap(client: AsyncClient, session: AsyncSession) -> None:
    await logged_in(client, session)
    huge = {"name": "x", "graph": {"padding": "a" * MAX_API_BODY}}
    response = await client.post("/api/patches", json=huge)
    assert response.status_code == 413

    async def chunks() -> Any:
        yield b'{"name": "x", "graph": {}}'

    chunked = await client.post(
        "/api/patches", content=chunks(), headers={"Content-Type": "application/json"}
    )
    assert chunked.status_code == 411
