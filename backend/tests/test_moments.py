"""The moments API on real Postgres: saving from the live patch or a sent patch, the render made
on save with its FLAC audio and features, renders per engine version, annotations, the list,
ownership, soft delete and validation."""

import io
import uuid
from typing import Any

import numpy as np
import pytest
import soundfile
from httpx import AsyncClient
from sqlalchemy import select
from sqlalchemy.ext.asyncio import AsyncSession

from app.engine import host
from app.engine.catalog import Catalog
from app.library.service import create_patch
from app.moments.models import Moment
from app.patch.models import LivePatch
from app.patch.schema import Patch
from app.render.features import FEATURES_VERSION
from app.users.models import User
from tests.moment_support import phrase, played_patch
from tests.test_library import act_as, logged_in


async def save(client: AsyncClient, body: dict[str, Any], expected: int = 201) -> dict[str, Any]:
    response = await client.post("/api/moments", json=body)
    assert response.status_code == expected, response.text
    data: dict[str, Any] = response.json()
    return data


async def current_user(session: AsyncSession, client: AsyncClient) -> User:
    me = (await client.get("/api/me")).json()
    user = await session.get(User, uuid.UUID(me["id"]))
    assert user is not None
    return user


async def test_a_saved_moment_is_rendered_and_its_audio_served(
    client: AsyncClient, session: AsyncSession, catalog: Catalog
) -> None:
    await logged_in(client, session)
    notes = phrase(note=57)
    moment = await save(
        client, {"title": "  Primo   momento ", "patch": played_patch(catalog), "notes": notes}
    )
    assert moment["title"] == "Primo momento"
    # Last note ends at 1.5 + 0.3 s, plus a two-second release.
    assert moment["duration_s"] == pytest.approx(3.8)
    assert moment["note_count"] == 4 and moment["notes"] == notes
    assert moment["module_types"][0] == "keyboard"
    (render,) = moment["renders"]
    assert render == moment["render"]
    assert render["current_engine"] is True
    assert render["engine_version"] == host.engine_version()
    assert (render["sample_rate"], render["frames"]) == (48000, round(3.8 * 48000))
    features = render["features"]
    assert features["level"]["silent"] is False
    assert features["register"]["pitch_name"] == "A3"
    assert features["tempo"]["source"] == "notes"
    assert features["tempo"]["bpm"] == pytest.approx(120, abs=1)
    # Four onsets over the 2.1 s the phrase sounds, release included.
    assert features["tempo"]["onset_rate_hz"] == pytest.approx(1.9, abs=0.3)

    audio = await client.get(render["audio_url"])
    assert audio.status_code == 200
    assert audio.headers["content-type"] == "audio/flac"
    assert audio.headers["etag"] == f'"{render["samples_sha256"]}"'
    assert len(audio.content) == render["audio_bytes"]
    samples, rate = soundfile.read(io.BytesIO(audio.content), dtype="float32")
    assert rate == 48000 and samples.shape == (render["frames"], 2)
    assert np.abs(samples).max() > 0.1
    # The mono patch is mirrored on both channels.
    assert np.array_equal(samples[:, 0], samples[:, 1])


async def test_a_moment_from_the_live_patch_keeps_its_snapshot(
    client: AsyncClient, session: AsyncSession, catalog: Catalog
) -> None:
    await logged_in(client, session)
    user = await current_user(session, client)
    assert (await save(client, {"notes": phrase()}, expected=409))["detail"].startswith("non c'è")
    document = await create_patch(
        session, user.id, name="Origine", graph=played_patch(catalog), catalog=catalog
    )
    live = LivePatch(
        user_id=user.id, patch=played_patch(catalog), version=7, document_id=document.id
    )
    session.add(live)
    await session.commit()

    moved = await save(client, {"notes": phrase(), "live_version": 6}, expected=409)
    assert "è cambiata" in moved["detail"]
    moment = await save(client, {"notes": phrase(), "live_version": 7, "duration_s": 2.5})
    assert (moment["patch_id"], moment["duration_s"]) == (str(document.id), 2.5)
    assert moment["patch"] == Patch.model_validate(live.patch).to_json()

    live.patch = {**live.patch, "modules": [], "cables": [], "layout": {"modules": {}}}
    await session.commit()
    again = (await client.get(f"/api/moments/{moment['id']}")).json()
    assert len(again["patch"]["modules"]) == 5


async def test_renders_are_kept_per_engine_version(
    client: AsyncClient,
    session: AsyncSession,
    catalog: Catalog,
    monkeypatch: pytest.MonkeyPatch,
) -> None:
    await logged_in(client, session)
    moment = await save(client, {"patch": played_patch(catalog), "notes": phrase(count=2)})
    first = moment["render"]
    same = await client.post(f"/api/moments/{moment['id']}/render", json={})
    assert same.status_code == 200 and same.json()["id"] == first["id"]

    monkeypatch.setattr(host, "engine_version", lambda: "a-newer-engine")
    newer = await client.post(f"/api/moments/{moment['id']}/render", json={})
    assert newer.status_code == 201, newer.text
    assert newer.json()["engine_version"] == "a-newer-engine"
    # Same binary underneath: the same samples.
    assert newer.json()["samples_sha256"] == first["samples_sha256"]
    detail = (await client.get(f"/api/moments/{moment['id']}")).json()
    assert [r["current_engine"] for r in detail["renders"]] == [True, False]
    assert detail["render"]["id"] == newer.json()["id"]
    old_audio = await client.get(first["audio_url"])
    assert old_audio.status_code == 200


async def test_annotations(client: AsyncClient, session: AsyncSession, catalog: Catalog) -> None:
    await logged_in(client, session)
    moment = await save(client, {"patch": played_patch(catalog), "notes": phrase(count=2)})
    url = f"/api/moments/{moment['id']}/annotations"
    empty = await client.post(url, json={"words": ["  "], "note": " "})
    assert empty.status_code == 422 and "vuoto" in empty.json()["detail"]
    assert (await client.post(url, json={"valence": 1.5})).status_code == 422

    body = {
        "valence": -0.4,
        "arousal": 0.2,
        "words": ["Malinconico", " notte  fonda", "malinconico"],
    }
    judged = await client.post(url, json=body)
    assert judged.status_code == 201, judged.text
    annotation = judged.json()
    assert annotation["words"] == ["malinconico", "notte fonda"]
    assert annotation["render_id"] == moment["render"]["id"]
    assert annotation["valence"] == pytest.approx(-0.4)
    later = await client.post(url, json={"note": "più cupo di quanto pensassi"})
    assert later.status_code == 201

    detail = (await client.get(f"/api/moments/{moment['id']}")).json()
    assert detail["annotation_count"] == 2
    assert detail["annotation"]["note"] == "più cupo di quanto pensassi"
    deleted = await client.request("DELETE", f"{url}/{annotation['id']}", json={})
    assert deleted.status_code == 204
    assert (await client.request("DELETE", f"{url}/{annotation['id']}", json={})).status_code == 404
    detail = (await client.get(f"/api/moments/{moment['id']}")).json()
    assert [a["note"] for a in detail["annotations"]] == ["più cupo di quanto pensassi"]

    other = await client.post(url, json={"valence": 0.1, "render_id": str(uuid.uuid4())})
    assert other.status_code == 404


async def test_list_rename_delete_and_ownership(
    client: AsyncClient, session: AsyncSession, catalog: Catalog
) -> None:
    owner = await logged_in(client, session)
    made = [
        await save(client, {"patch": played_patch(catalog), "notes": phrase(count=1), "title": t})
        for t in ("uno", "due", "tre")
    ]
    page = (await client.get("/api/moments?limit=2")).json()
    assert [m["title"] for m in page["moments"]] == ["tre", "due"]
    assert page["moments"][0]["render"]["features"]["version"] == FEATURES_VERSION
    rest = (await client.get(f"/api/moments?limit=2&before={page['next_before']}")).json()
    assert ([m["title"] for m in rest["moments"]], rest["next_before"]) == (["uno"], None)

    first = made[0]["id"]
    renamed = await client.patch(f"/api/moments/{first}", json={"title": "  "})
    assert renamed.status_code == 200 and renamed.json()["title"] is None
    long = await client.patch(f"/api/moments/{first}", json={"title": "x" * 121})
    assert long.status_code == 422

    await logged_in(client, session)
    assert (await client.get("/api/moments")).json()["moments"] == []
    for method, path in [
        ("GET", f"/api/moments/{first}"),
        ("PATCH", f"/api/moments/{first}"),
        ("DELETE", f"/api/moments/{first}"),
        ("POST", f"/api/moments/{first}/render"),
        ("GET", made[0]["render"]["audio_url"]),
        ("POST", f"/api/moments/{first}/annotations"),
    ]:
        body: dict[str, Any] | None = {"title": "mio"} if method == "PATCH" else {"valence": 0.0}
        if method in ("GET", "DELETE"):
            body = {} if method == "DELETE" else None
        response = await client.request(method, path, json=body)
        assert response.status_code == 404, (method, path)

    act_as(client, owner)
    assert (await client.request("DELETE", f"/api/moments/{first}", json={})).status_code == 204
    assert (await client.get(f"/api/moments/{first}")).status_code == 404
    assert len((await client.get("/api/moments")).json()["moments"]) == 2
    row = await session.get(Moment, uuid.UUID(first))
    assert row is not None and row.deleted_at is not None


LATE_NOTE = {"time_s": 1.0, "note": 60, "velocity": 1, "duration_s": 1}


@pytest.mark.parametrize(
    ("change", "message"),
    [
        ({"notes": []}, "durata"),
        ({"duration_s": 1.0, "notes": [LATE_NOTE]}, "dopo la fine"),
        ({"duration_s": 61.0}, "60"),
        ({"notes": [{"time_s": 0, "note": 128, "velocity": 1, "duration_s": 1}]}, None),
        ({"notes": [{"time_s": 0, "note": 60, "velocity": 0, "duration_s": 1}]}, None),
        ({"notes": [{"time_s": 0, "note": "60", "velocity": 1, "duration_s": 1}]}, None),
        ({"notes": [{"time_s": 0, "note": 60, "velocity": 1, "duration_s": 1, "x": 1}]}, None),
        ({"notes": phrase(count=1) * 1001}, None),
        ({"tempo_bpm": 10}, None),
        ({"color": "red"}, None),
        ({"patch": {"schema_version": 2, "modules": [{"id": "x", "type": "nope", "params": {}}],
                    "cables": [], "layout": {"modules": {"x": {"x": 0, "y": 0}}}}}, "nope"),
        ({"patch": None, "patch_id": str(uuid.uuid4())}, None),
    ],
)  # fmt: skip
async def test_invalid_moments_are_refused(
    client: AsyncClient,
    session: AsyncSession,
    catalog: Catalog,
    change: dict[str, Any],
    message: str | None,
) -> None:
    await logged_in(client, session)
    user = await current_user(session, client)
    body = {"patch": played_patch(catalog), "notes": phrase(count=1), **change}
    refused = await save(client, body, expected=422)
    if message is not None:
        assert message in str(refused["detail"])
    assert (await session.scalars(select(Moment).where(Moment.user_id == user.id))).first() is None


async def test_a_patch_id_must_be_the_users(
    client: AsyncClient, session: AsyncSession, catalog: Catalog
) -> None:
    await logged_in(client, session)
    user = await current_user(session, client)
    mine = await create_patch(
        session, user.id, name="Mia", graph=played_patch(catalog), catalog=catalog
    )
    await session.commit()
    body = {"patch": played_patch(catalog), "notes": phrase(count=1)}
    assert (await save(client, {**body, "patch_id": str(mine.id)}))["patch_id"] == str(mine.id)
    await logged_in(client, session)
    refused = await client.post("/api/moments", json={**body, "patch_id": str(mine.id)})
    assert refused.status_code == 404
