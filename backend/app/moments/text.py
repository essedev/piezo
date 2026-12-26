"""Titles, words and notes of moments and annotations, cleaned and checked for the API.

Spaces are collapsed and empty text becomes None (or no word); text too long answers 422 with
a readable message.
"""

from fastapi import HTTPException, status

from app.core.locale import say
from app.moments.models import MAX_ANNOTATION_NOTE, MAX_TITLE
from app.moments.views import MAX_WORD_LENGTH


def _too_long(what: str, limit: int) -> HTTPException:
    return HTTPException(
        status.HTTP_422_UNPROCESSABLE_CONTENT,
        say(f"{what} is longer than {limit} characters", f"{what} supera i {limit} caratteri"),
    )


def clean_title(title: str | None) -> str | None:
    """A moment's title with its spaces collapsed; None when empty."""
    cleaned = " ".join((title or "").split())
    if len(cleaned) > MAX_TITLE:
        raise _too_long(say("the title", "il titolo"), MAX_TITLE)
    return cleaned or None


def clean_words(words: list[str]) -> list[str]:
    """An annotation's words: spaces collapsed, lowercase, empties and repeats dropped."""
    result: list[str] = []
    for word in words:
        cleaned = " ".join(word.split()).lower()
        if len(cleaned) > MAX_WORD_LENGTH:
            raise _too_long(
                say(f'the word "{cleaned[:20]}…"', f'la parola "{cleaned[:20]}…"'), MAX_WORD_LENGTH
            )
        if cleaned and cleaned not in result:
            result.append(cleaned)
    return result


def clean_note(note: str | None) -> str | None:
    """An annotation's note, trimmed; None when empty. Line breaks are kept."""
    cleaned = (note or "").strip()
    if len(cleaned) > MAX_ANNOTATION_NOTE:
        raise _too_long(say("the note", "la nota"), MAX_ANNOTATION_NOTE)
    return cleaned or None
