"""Folders of the library on real Postgres: the page's API (create, rename, delete, move, the
guards) and the MCP tools that save into a folder and move patches."""

import uuid
from typing import Any

from httpx import AsyncClient
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.library.folders import MAX_FOLDERS_PER_USER
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.test_library import act_as, logged_in, save
from tests.test_mcp_render import bare_patch
from tests.test_mcp_tools import sessions

__all__ = ["sessions"]  # fixture


async def folder(client: AsyncClient, name: str) -> dict[str, Any]:
    response = await client.post("/api/folders", json={"name": name})
    assert response.status_code == 201, response.text
    body: dict[str, Any] = response.json()
    return body


async def folder_of(client: AsyncClient, patch_id: str) -> str | None:
    listed = (await client.get("/api/patches")).json()
    value: str | None = next(p["folder_id"] for p in listed if p["id"] == patch_id)
    return value


async def delete(client: AsyncClient, folder_id: str) -> int:
    # Unsafe requests carry the JSON content type, even without a body (CSRF guard).
    path = f"/api/folders/{folder_id}"
    headers = {"Content-Type": "application/json"}
    return (await client.request("DELETE", path, headers=headers)).status_code


async def move(client: AsyncClient, ids: list[str], folder_id: str | None) -> int:
    response = await client.post(
        "/api/patches/move", json={"patch_ids": ids, "folder_id": folder_id}
    )
    return response.status_code


async def test_folders_group_patches_and_leave_them_when_deleted(
    client: AsyncClient, session: AsyncSession
) -> None:
    await logged_in(client, session)
    kick = await save(client, "Cassa")
    snare = await save(client, "Rullante")
    loose = await save(client, "Libera")
    before = (await client.get("/api/patches")).json()
    order = [p["id"] for p in before]
    saved_at = {p["id"]: p["updated_at"] for p in before}
    teaser = await folder(client, "  launch   teaser ")
    assert teaser["name"] == "launch teaser"
    await folder(client, "Archivio")
    assert [f["name"] for f in (await client.get("/api/folders")).json()] == [
        "Archivio",
        "launch teaser",
    ]

    assert await move(client, [kick["id"], snare["id"]], teaser["id"]) == 204
    assert await folder_of(client, kick["id"]) == teaser["id"]
    assert await folder_of(client, loose["id"]) is None
    # Moving is not a save: the library keeps its order and every patch its saving time.
    after = (await client.get("/api/patches")).json()
    assert [p["id"] for p in after] == order
    assert {p["id"]: p["updated_at"] for p in after} == saved_at

    renamed = await client.patch(f"/api/folders/{teaser['id']}", json={"name": "Teaser"})
    assert renamed.json()["name"] == "Teaser"

    assert await delete(client, teaser["id"]) == 204
    assert [f["name"] for f in (await client.get("/api/folders")).json()] == ["Archivio"]
    assert await folder_of(client, kick["id"]) is None
    left = (await client.get("/api/patches")).json()
    assert {p["id"]: p["updated_at"] for p in left} == saved_at

    assert await move(client, [snare["id"]], None) == 204


async def test_folder_names_and_limits(client: AsyncClient, session: AsyncSession) -> None:
    await logged_in(client, session)
    first = await folder(client, "Prove")
    duplicate = await client.post("/api/folders", json={"name": "prove"})
    assert duplicate.status_code == 409 and "Prove" not in duplicate.json()["detail"]
    for name in ("", "   ", "x" * 61):
        assert (await client.post("/api/folders", json={"name": name})).status_code == 422
    other = await folder(client, "Altro")
    taken = await client.patch(f"/api/folders/{other['id']}", json={"name": "PROVE"})
    assert taken.status_code == 409
    # Its own name in another case is no clash.
    same = await client.patch(f"/api/folders/{first['id']}", json={"name": "PROVE"})
    assert same.status_code == 200

    for n in range(MAX_FOLDERS_PER_USER - 2):
        await folder(client, f"Cartella {n}")
    full = await client.post("/api/folders", json={"name": "Una di troppo"})
    assert full.status_code == 409

    # A deleted folder's name is free again.
    await delete(client, other["id"])
    assert (await client.post("/api/folders", json={"name": "Altro"})).status_code == 201


async def test_another_users_folders_and_patches_are_out_of_reach(
    client: AsyncClient, session: AsyncSession
) -> None:
    owner = await logged_in(client, session)
    theirs = await folder(client, "Mie")
    patch = await save(client, "Mia")
    await logged_in(client, session)
    mine = await folder(client, "Mie")  # the same name for another user
    assert await move(client, [patch["id"]], mine["id"]) == 404
    own = await save(client, "Altra")
    assert await move(client, [own["id"]], theirs["id"]) == 404
    assert await delete(client, theirs["id"]) == 404
    assert (
        await client.patch(f"/api/folders/{theirs['id']}", json={"name": "x"})
    ).status_code == 404
    # All or nothing: one patch that is not there moves none.
    assert await move(client, [own["id"], str(uuid.uuid4())], mine["id"]) == 404
    assert await folder_of(client, own["id"]) is None
    act_as(client, owner)
    assert await folder_of(client, patch["id"]) is None


async def test_folders_need_a_login_and_the_page_origin(
    client: AsyncClient, session: AsyncSession
) -> None:
    assert (await client.get("/api/folders")).status_code == 401
    await logged_in(client, session)
    made = await folder(client, "Prove")
    assert (await client.delete(f"/api/folders/{made['id']}")).status_code == 403
    del client.headers["Origin"]
    assert (await client.post("/api/folders", json={"name": "x"})).status_code == 403


async def test_mcp_saves_into_a_folder_and_moves_patches(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:read", "patch:write"])
        failed, kick = await call_tool(
            client,
            token,
            "save_patch",
            {"patch": bare_patch(), "name": "Cassa", "folder": "launch  teaser"},
        )
        assert not failed, kick
        assert kick["folder"] == "launch teaser"
        failed, loose = await call_tool(
            client, token, "save_patch", {"patch": bare_patch(), "name": "Libera"}
        )
        assert not failed, loose

        failed, listed = await call_tool(client, token, "list_patches")
        folders = {p["name"]: p["folder"] for p in listed["patches"]}
        assert folders == {"Cassa": "launch teaser", "Libera": None}
        assert listed["folders"] == ["launch teaser"]

        # The same folder whatever the case, and a new one created on the way.
        failed, moved = await call_tool(
            client,
            token,
            "move_patches",
            {"patch_ids": [kick["patch_id"], loose["patch_id"]], "folder": "Prove"},
        )
        assert not failed and moved == {"moved": 2, "folder": "Prove"}
        failed, moved = await call_tool(
            client,
            token,
            "move_patches",
            {"patch_ids": [kick["patch_id"]], "folder": "launch teaser"},
        )
        assert moved["folder"] == "launch teaser"
        failed, listed = await call_tool(client, token, "list_patches")
        assert sorted(listed["folders"]) == ["Prove", "launch teaser"]

        failed, moved = await call_tool(
            client, token, "move_patches", {"patch_ids": [kick["patch_id"]], "folder": None}
        )
        assert not failed and moved["folder"] is None

        failed, error = await call_tool(
            client, token, "move_patches", {"patch_ids": [str(uuid.uuid4())], "folder": "Prove"}
        )
        assert failed and "Nothing moved" in error

        failed, error = await call_tool(
            client, token, "save_patch", {"patch": bare_patch(), "name": "Vuota", "folder": "  "}
        )
        assert failed and "Nothing was saved" in error
        failed, listed = await call_tool(client, token, "list_patches")
        assert "Vuota" not in {p["name"] for p in listed["patches"]}
