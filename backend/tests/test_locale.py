"""The language of the backend's messages: who decides it, request by request."""

import httpx
import pytest

from app.core.config import get_settings
from app.core.locale import Text, get_locale, preferred, read, say, speaking
from app.main import app
from app.songs.novelty import reason_text
from app.songs.render import INTERRUPTED, failure_text


def test_messages_are_in_english_until_someone_asks_for_italian() -> None:
    both = Text("Song not found.", "Brano non trovato.")
    assert get_locale() == "en" and say("one", "uno") == "one" and read(both) == both.en
    with speaking("it"):
        assert say("one", "uno") == "uno" and read(both) == both.it
        with speaking("en"):
            assert say("one", "uno") == "one"
        assert say("one", "uno") == "uno"
    assert get_locale() == "en"


@pytest.mark.parametrize(
    ("accepted", "locale"),
    [
        ("", "en"),
        ("it-IT,it;q=0.9,en-US;q=0.8", "it"),
        ("en-US,en;q=0.9,it;q=0.8", "en"),
        ("de-DE,de;q=0.9,it;q=0.8,en;q=0.7", "it"),
        ("fr-FR,fr;q=0.9", "en"),
        ("IT", "it"),
    ],
)
def test_the_browser_decides_when_the_page_says_nothing(accepted: str, locale: str) -> None:
    assert preferred(accepted) == locale


@pytest.mark.parametrize(
    ("headers", "message"),
    [
        ({}, "login required"),
        ({"X-Piezo-Language": "it"}, "accesso richiesto"),
        ({"X-Piezo-Language": "en", "Accept-Language": "it"}, "login required"),
        ({"X-Piezo-Language": "fr", "Accept-Language": "it"}, "login required"),
        ({"Accept-Language": "it-IT,it;q=0.9"}, "accesso richiesto"),
    ],
)
async def test_a_request_is_answered_in_its_language(headers: dict[str, str], message: str) -> None:
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as http:
        answer = await http.get("/api/me/preferences", headers=headers)
        assert answer.status_code == 401 and answer.json()["detail"] == message
        # The language belongs to the request: the next one starts over.
        assert (await http.get("/api/me/preferences")).json()["detail"] == "login required"


async def test_an_mcp_client_reads_english_whatever_it_sends() -> None:
    public = get_settings().public_url
    asked = {"X-Piezo-Language": "it", "Accept-Language": "it", "Origin": public}
    transport = httpx.ASGITransport(app=app)
    async with httpx.AsyncClient(transport=transport, base_url=public) as http:
        answer = await http.post("/mcp", json={}, headers=asked)
        assert answer.status_code == 401
        assert answer.json()["error_description"] == "a valid access token is needed"


def test_what_a_render_stored_is_read_in_the_language_of_who_asks() -> None:
    reason = 'too close to "Bordone" (likeness 0.93)'
    italian = "somiglia troppo a «Bordone» (somiglianza 0,93)"
    # Rows written before the page spoke English hold the Italian text.
    for stored in (reason, italian):
        assert reason_text(stored) == reason
        with speaking("it"):
            assert reason_text(stored) == italian
    for stored in INTERRUPTED:
        assert failure_text(stored) == INTERRUPTED.en
        with speaking("it"):
            assert failure_text(stored) == INTERRUPTED.it
    # Words of a person or an agent stay theirs.
    assert reason_text("troppo lenta") == failure_text("troppo lenta") == "troppo lenta"
    assert reason_text(None) is None and failure_text(None) is None
