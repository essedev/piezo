"""Names of saved patches, cleaned and checked the same way by the page's API and the MCP tools."""

MAX_NAME_LENGTH = 120


class InvalidName(ValueError):
    """A name that is empty or too long; the message is for the user, in Italian."""


def checked_name(name: str) -> str:
    """The name with its spaces collapsed; InvalidName when empty or too long."""
    cleaned = " ".join(name.split())
    if not cleaned:
        raise InvalidName("il nome non può essere vuoto")
    if len(cleaned) > MAX_NAME_LENGTH:
        raise InvalidName(f"il nome supera i {MAX_NAME_LENGTH} caratteri")
    return cleaned


def clean_name(name: str) -> str:
    """checked_name for an HTTP endpoint: 422 with the readable message."""
    # Imported here: the MCP tools use checked_name without pulling in FastAPI.
    from fastapi import HTTPException, status

    try:
        return checked_name(name)
    except InvalidName as error:
        raise HTTPException(status.HTTP_422_UNPROCESSABLE_CONTENT, str(error)) from None
