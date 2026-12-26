"""The MCP server of piezo: its tools, its instructions and the Streamable HTTP session manager.

One server per application (create_app), stateless: every request carries everything it needs,
so a restart drops nothing and the 2026-07-28 protocol needs no session at all; clients of the
older handshake get a fresh transport per request. Tool arguments are strict: an unknown
argument is refused, and `additionalProperties: false` is in the schema clients see, because a
wrong argument ignored in silence would give a model a result it did not ask for.
"""

from collections.abc import Callable
from contextlib import AbstractAsyncContextManager
from typing import Any, cast

from mcp.server.mcpserver import MCPServer
from mcp.server.mcpserver.tools.base import Tool
from mcp.server.mcpserver.utilities.func_metadata import ArgModelBase
from mcp.server.transport_security import TransportSecuritySettings
from mcp_types import ToolAnnotations
from pydantic import ConfigDict
from starlette.applications import Starlette

from app.core.config import get_settings
from app.mcp import (
    draft_tools,
    library_tools,
    moment_tools,
    read_tools,
    render_tools,
    session_tools,
    song_tools,
    voice_tools,
    write_tools,
)
from app.mcp.instructions import INSTRUCTIONS
from app.oauth.urls import public_host

# The largest request body /mcp reads: a replace_patch of a large patch is a few tens of KiB.
MAX_BODY = 1024 * 1024

READ_ONLY = ToolAnnotations(read_only_hint=True, open_world_hint=False)
# Writes change a shared patch but never lose anything: every change can be undone.
EDIT = ToolAnnotations(read_only_hint=False, destructive_hint=False, open_world_hint=False)
REPLACE = ToolAnnotations(read_only_hint=False, destructive_hint=True, open_world_hint=False)

_READ: list[tuple[str, str, Callable[..., Any]]] = [
    ("get_catalog", "Module catalog", read_tools.get_catalog_tool),
    ("get_patch", "Live patch", read_tools.get_patch_tool),
    ("get_study_page", "Studio page: guide or module", read_tools.get_study_page_tool),
    ("get_history", "History of the live patch", read_tools.get_history_tool),
    ("get_session", "Pages, audio and held notes", session_tools.get_session_tool),
    ("check_patch", "Check the patch without hearing it", session_tools.check_patch_tool),
    ("list_patches", "Saved patches and demos", library_tools.list_patches_tool),
    ("render_patch", "Render a patch and measure it", render_tools.render_patch_tool),
    ("render_audio", "Render a patch to a FLAC link", render_tools.render_audio_tool),
    ("list_moments", "The user's saved moments", moment_tools.list_moments_tool),
    ("get_moment", "One saved moment in full", moment_tools.get_moment_tool),
    ("search_moments", "Search saved moments by sound", moment_tools.search_moments_tool),
    ("list_songs", "The user's songs", song_tools.list_songs_tool),
    ("get_song", "One song", song_tools.get_song_tool),
    ("list_example_songs", "The songs piezo comes with", song_tools.list_example_songs_tool),
    ("get_example_song", "An example song whole", song_tools.get_example_song_tool),
    ("search_songs", "Search songs by sound", song_tools.search_songs_tool),
    ("render_song", "Render a song: mix and tracks", song_tools.render_song_tool),
    ("get_song_render", "Follow a song render", song_tools.get_song_render_tool),
    ("list_rounds", "The user's rounds of drafts", draft_tools.list_rounds_tool),
    ("get_round", "One round of drafts", draft_tools.get_round_tool),
    ("fit_tempo", "Tempos that put cues on the beat", draft_tools.fit_tempo_tool),
    ("list_voices", "Voices: saved sub-patches and their taste", voice_tools.list_voices_tool),
    ("get_voice", "One voice, ready to copy", voice_tools.get_voice_tool),
]
_WRITE: list[tuple[str, str, Callable[..., Any]]] = [
    ("apply_operations", "Apply operations", write_tools.apply_operations_tool),
    ("add_module", "Add a module", write_tools.add_module_tool),
    ("undo", "Undo", write_tools.undo_tool),
    ("redo", "Redo", write_tools.redo_tool),
    ("play_test_note", "Play a test note", write_tools.play_test_note_tool),
    ("arrange", "Arrange the modules", session_tools.arrange_tool),
    ("open_patch", "Open a saved patch or a demo", library_tools.open_patch_tool),
    ("save_patch", "Save a patch", library_tools.save_patch_tool),
    ("move_patches", "Group saved patches in a folder", library_tools.move_patches_tool),
    ("create_song", "Create a song", song_tools.create_song_tool),
    ("copy_example_song", "Copy an example song", song_tools.copy_example_song_tool),
    ("start_round", "Open a round of drafts", draft_tools.start_round_tool),
    ("discard_draft", "Discard a draft", draft_tools.discard_draft_tool),
    ("add_voice", "Put a voice in the patch", voice_tools.add_voice_tool),
    ("refresh_voice", "Update a sub-patch from the library", voice_tools.refresh_voice_tool),
    ("save_voice", "Save a sub-patch as a voice", voice_tools.save_voice_tool),
]
# Changes of a song replace what was there, without undo: clients may ask the user first.
_REPLACE: list[tuple[str, str, Callable[..., Any]]] = [
    ("update_song", "Change a song's tempo, meter or length", song_tools.update_song_tool),
    ("set_tracks", "Add or change tracks of a song", song_tools.set_tracks_tool),
    ("restore_song", "Bring back what a render heard", song_tools.restore_song_tool),
    ("remove_track", "Remove a track from a song", song_tools.remove_track_tool),
    ("delete_song", "Delete a song", song_tools.delete_song_tool),
]

WRITE_TOOLS = frozenset(name for name, _, _ in [*_WRITE, *_REPLACE])
"""The tools that need patch:write; the endpoint answers 403 to them without it."""


def _require_discriminators(schema: dict[str, Any]) -> None:
    # Operations default their `op` for Python callers; on the wire it is what picks the kind.
    for definition in schema.get("$defs", {}).values():
        if "op" in definition.get("properties", {}):
            required = definition.setdefault("required", [])
            if "op" not in required:
                required.insert(0, "op")


def strict_tool(fn: Callable[..., Any], name: str, title: str, hints: ToolAnnotations) -> Tool:
    """A tool whose arguments refuse unknown keys, with the schema that says so."""
    tool = Tool.from_function(
        fn, name=name, title=title, annotations=hints, structured_output=False
    )
    loose = tool.fn_metadata.arg_model
    strict = cast(
        type[ArgModelBase],
        type(
            loose.__name__,
            (loose,),
            {"model_config": ConfigDict(arbitrary_types_allowed=True, extra="forbid")},
        ),
    )
    tool.fn_metadata.arg_model = strict
    schema = strict.model_json_schema(by_alias=True)
    _require_discriminators(schema)
    tool.parameters = schema
    return tool


def build_server() -> MCPServer[Any]:
    """The MCP server with every tool; its session manager is created here too."""
    tools = [strict_tool(fn, name, title, READ_ONLY) for name, title, fn in _READ]
    tools += [strict_tool(fn, name, title, EDIT) for name, title, fn in _WRITE]
    tools += [strict_tool(fn, name, title, REPLACE) for name, title, fn in _REPLACE]
    server: MCPServer[Any] = MCPServer(
        "piezo",
        title="piezo",
        description="The live patch of piezo, a modular synthesizer played in the browser.",
        instructions=INSTRUCTIONS,
        website_url=get_settings().public_url,
        tools=tools,
    )
    # The Starlette app it returns is not used: /mcp is piezo's own endpoint, which checks the
    # token first (app/mcp/endpoint.py). This call creates the session manager.
    server.streamable_http_app(
        stateless_http=True,
        json_response=True,
        transport_security=transport_security(),
        max_request_body_size=MAX_BODY,
    )
    return server


def allowed_hosts() -> list[str]:
    """The Host values /mcp answers: the public host, bare and with any port.

    Behind a proxy that sends the port explicitly, a list with the bare name only would answer
    421 to every request, which clients read as a broken transport.
    """
    host = public_host()
    return [host, f"{host}:*"]


def transport_security() -> TransportSecuritySettings:
    """DNS rebinding protection of /mcp: the public host, and the pages allowed to call it."""
    settings = get_settings()
    return TransportSecuritySettings(
        enable_dns_rebinding_protection=True,
        allowed_hosts=allowed_hosts(),
        allowed_origins=[settings.public_url, *settings.mcp_allowed_origins],
    )


def mcp_of(app: Starlette) -> MCPServer[Any]:
    """The MCP server of an application, created with it in app.main."""
    return cast(MCPServer[Any], app.state.mcp)


def running(app: Starlette) -> AbstractAsyncContextManager[None]:
    """The session manager's run, to hold for the application's lifetime."""
    return mcp_of(app).session_manager.run()
