"""Finished audio through MCP, the engine and real Postgres."""

import io
import uuid
from zipfile import ZipFile

import numpy as np
import soundfile
from sqlalchemy.ext.asyncio import AsyncSession, async_sessionmaker

from app.render.engine import samples_sha256
from app.songs.mixing import limit, wrap_tail
from app.songs.render import wait_render
from app.songs.tracks import wav_of
from tests.mcp_support import access_token, browser, call_tool, mcp_app
from tests.test_auth import log_in
from tests.test_mcp_tools import sessions
from tests.test_songs import bare, clip, download, patch_json

__all__ = ["sessions"]

RATE = 48000


def test_loop_follows_the_original_waveform_through_the_seam() -> None:
    frames = RATE + 13
    signal = np.sin(np.arange(frames + RATE) * 0.02).astype(np.float32)
    signal[:1000] = 0.5
    wrapped = wrap_tail(signal, frames, RATE)
    assert len(wrapped) == frames
    assert wrapped[0] == signal[frames]
    assert abs(wrapped[-1] - wrapped[0]) <= 0.021
    assert abs(wrapped[RATE - 1] - wrapped[RATE]) <= 0.021
    # A peak at the start reduces the gain on the previous lap, too.
    wrapped[:100] = 2
    limited = limit(wrapped, wrapped, -1, RATE, loop=True).left
    assert abs(limited[-1]) <= 0.45 * abs(wrapped[-1])


def test_stems_preserve_float_headroom_and_mix_clips_only_at_full_scale() -> None:
    samples = np.array([-3.0, -0.5, 0.000002, 0.9, 3.0], dtype=np.float32)
    stem, _ = soundfile.read(io.BytesIO(wav_of(samples, samples, stem=True)))
    assert np.array_equal(stem[:, 0], samples)
    mix, _ = soundfile.read(io.BytesIO(wav_of(samples, samples)))
    np.testing.assert_allclose(mix[:, 0], np.clip(samples, -1, 1), atol=2**-23)


async def test_loop_exports_include_tail_without_lengthening_the_song(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as client:
        token, _ = await access_token(app, sessions, scopes=["patch:write"])
        _, made = await call_tool(
            client,
            token,
            "create_song",
            {
                "title": "Giro",
                "length_beats": 2,
                "tempo_bpm": 120,
                "tracks": [
                    {
                        "id": "low",
                        "patch": bare(),
                        "clips": [clip(0, [(1.5, 36, 1)])],
                        "pan": -1,
                        "gain_db": -6,
                    },
                    {
                        "id": "high",
                        "patch": bare(),
                        "clips": [clip(0, [(0.5, 72, 0.5)])],
                        "pan": 1,
                        "level": [{"beat": 0, "value": -12}],
                    },
                ],
            },
        )
        args = {"song_id": made["song_id"], "wait_s": 50}
        _, plain = await call_tool(client, token, "render_song", args)
        _, loop = await call_tool(
            client, token, "render_song", {**args, "loop": True, "stems": True, "detail": True}
        )
        assert loop["status"] == "done", loop
        assert loop["loop"] and loop["render_id"] != plain["render_id"]
        assert loop["frames"] == RATE and loop["sample_rate"] == RATE
        _, followed = await call_tool(
            client, token, "get_song_render", {"render_id": loop["render_id"]}
        )
        assert followed["wav_url"] == loop["wav_url"]
        assert followed["stems_zip_url"] == loop["stems_zip_url"]
        normal = await download(client, plain["wav_url"])
        wav = await client.get(loop["wav_url"])
        assert soundfile.info(io.BytesIO(wav.content)).subtype == "PCM_24"
        mix, rate = soundfile.read(io.BytesIO(wav.content))
        assert rate == RATE and mix.shape == normal.shape == (RATE, 2)
        assert not normal[:1000, 0].any()
        assert np.max(np.abs(mix[:1000, 0])) > 0.01
        assert abs(mix[0, 0] - mix[-1, 0]) < 0.01
        assert (await client.get(loop["mix"]["audio"]["url"] + "/stems.zip")).status_code == 404
        zipped = await client.get(loop["stems_zip_url"])
        assert zipped.headers["content-type"] == "application/zip"
        with ZipFile(io.BytesIO(zipped.content)) as archive:
            assert archive.namelist() == ["01-low.wav", "02-high.wav"]
            summed = np.zeros(mix.shape, dtype=np.float32)
            for i, name in enumerate(archive.namelist()):
                source = io.BytesIO(archive.read(name))
                assert soundfile.info(source).subtype == "FLOAT"
                source.seek(0)
                stem, rate = soundfile.read(source, dtype="float32")
                assert rate == RATE and stem.shape == mix.shape and not stem[:, 1 - i].any()
                assert samples_sha256(*stem.T) == loop["tracks"][i]["samples_sha256"]
                summed += stem
        assert samples_sha256(*summed.T) == loop["mix"]["samples_sha256"]
        np.testing.assert_allclose(summed, mix, atol=2**-23)


async def test_owner_exports_exact_video_length_and_sees_version_conflicts(
    sessions: async_sessionmaker[AsyncSession],
) -> None:
    async with mcp_app(sessions) as app, browser(app) as page, browser(app) as other:
        _, user = await access_token(app, sessions, scopes=["patch:write"])
        await log_in(page, user.email)
        document = {
            "tempo_bpm": 121.154,
            "length_beats": 44.019,
            "length_s": 654 / 30,
            "tracks": [
                {
                    "id": "test",
                    "name": "Test",
                    "patch": patch_json(),
                    "clips": [clip(0, [(0, 60, 1)])],
                }
            ],
        }
        created = (
            await page.post("/api/songs", json={"title": "Video", "document": document})
        ).json()
        song = f"/api/songs/{created['id']}"
        url = f"{song}/renders"
        assert (await page.get(url)).json() is None
        assert (await page.post(url, json={"expected_version": 2})).status_code == 409
        job = (await page.post(url, json={"expected_version": 1, "stems": True})).json()
        assert job["status"] == "queued"
        path = f"{url}/{job['id']}"
        assert (await other.get(path)).status_code == 401
        _, stranger = await access_token(app, sessions, scopes=["patch:read"])
        await log_in(other, stranger.email)
        assert (await other.get(path)).status_code == 404
        assert (await other.post(url, json={"expected_version": 1})).status_code == 404
        assert (
            await page.put(
                f"{song}/document",
                json={
                    "document": document,
                    "expected_version": 1,
                    "title": "Video 2",
                },
            )
        ).status_code == 200
        await wait_render(app, uuid.UUID(job["id"]), 50)
        response = await page.get(path)
        assert "/api/audio/" not in response.text
        done = response.json()
        assert done["current_version"] == 2 and done["song_version"] == 1
        assert done["status"] == "done" and done["frames"] == 1046400
        assert done == (await page.get(url)).json()
        assert (await page.get(url + "?loop=true")).json() is None
        for fmt in ("flac", "wav", "stems.zip"):
            link = f"{path}/download/{fmt}"
            assert (await other.get(link)).status_code == 404
            file = await page.get(link)
            assert file.status_code == 200 and "attachment" in file.headers["content-disposition"]
            audio = io.BytesIO(file.content)
            if fmt == "stems.zip":
                with ZipFile(audio) as zip_file:
                    audio = io.BytesIO(zip_file.read("01-test.wav"))
            assert soundfile.info(audio).frames == 1046400
