# Live session

The server is in `backend/app/live/` and `backend/app/patch/`, the page in `frontend/src/features/patch/` (`lib/live-session.ts` and `hooks/use-patch-session.ts`). Why the backend owns the patch is in [ARCHITECTURE](../ARCHITECTURE.md) #Key decisions; here are the protocol and its rules.

## Model

- Every user has a live patch (`live_patch`) with a version number that grows by one at every change. Only the backend changes it: it applies the operations, writes patch, version and history row (`patch_change`) in the same transaction, then tells every connected client.
- Clients are peers: one or more browser tabs and the MCP clients ([mcp](mcp.md)). None has a fast lane.
- The page plays its local copy: whoever turns a knob hears the change at once, without waiting for the server.

## Document

The live patch edits a document: a patch saved in "My patches", or an untitled patch. Why the model is an editable document and not immutable snapshots is in [ARCHITECTURE](../ARCHITECTURE.md) #Key decisions; the fields are in [DATABASE_SCHEMA](../DATABASE_SCHEMA.md) (`live_patch.document_id`, `saved_version`, `patch_change.document_switch`), the logic in `backend/app/patch/document.py` and `backend/app/library/documents.py`.

- **Document and unsaved changes.** `document_id` is the open saved patch (empty: untitled), `saved_version` the version of the live patch when it was last saved or opened. There are unsaved changes when the version differs, or when the content is saved nowhere (`saved_version` empty, for example after deleting the open document). A new patch, empty or from a demo, is untitled and has no changes. An untitled patch opened from a demo keeps the demo's title (`live_patch.title`): it is the name shown, and "Save as" suggests it; saving gives it a document, whose name takes the place of the title. The title is on both sides of `document_switch`, so undo and redo bring it back.
- **Opening and starting.** Opening a saved patch or a demo, or starting a new patch, replaces the live patch with a single `replace_patch` change: it can be undone, stays in the history and reaches the pages as a `change`. The document changes in the same transaction. Over unsaved changes it is refused (409, or the tool's result) until the caller says to discard them (`discard_unsaved`): the page asks the user. No automatic copy is made.
- **Undoing an opening** goes back to the previous document, with its unsaved changes if there were any; redoing it goes back to the opened document. After every undo or redo on a document, if the content is again equal to the saved graph the unsaved changes go away. An untitled patch has no such comparison: undoing all the way back to the start leaves it "changed", a harmless false alarm.
- **Saving** overwrites the graph of the open document (`updated_at` changes); on an untitled patch it is refused: that takes **Save as**, which creates a new patch, child of the open document (`parent_id`, the genealogy), and opens it. Saving is not a change to the patch: it touches neither version nor history, and the pages receive a `document` message. The same message arrives when the open document is renamed or deleted.

## Presence

Every page tells the server whether its audio is on and which notes are held, with a `presence` message at every change. The server keeps it in memory, on the connection, without answering and without writing to the database; the MCP tool `get_session` reads it. A page that closes leaves the count.

## The page: confirmed state and pending changes

The page holds two things:
- the **confirmed patch**, the last version received from the server;
- the **pending changes**, the groups of operations sent and not yet confirmed, in order.

The patch that is seen and heard is the confirmed one with the pending changes reapplied on top, in order. Whenever a change arrives, its own or another client's, the page updates the confirmed patch, takes the confirmed group out of the queue if it is its own, and reapplies the others. A group that no longer applies to the new base is dropped silently, because the server will refuse it anyway.

## Concurrency: applied to the current version

The server applies every group to the patch as it is at that moment, not to the version the client had seen. Operations make sense on a newer base too: two different knobs, a module moved while another client connects a cable. A group is refused only if it is not valid on the current patch, for example a cable to a module that was just removed. The client still sends the version it had seen: it serves the logs, and the strict comparison an MCP client asks for with `expected_version`.

Rejected: refusing on a version mismatch. With the LLM and the player at work together, every change arriving in between would turn a knob back under the player's fingers.

## Undo and redo

- There is one stack per patch, shared by all clients and all authors: undo removes the last change, whoever made it. The patch is a single object, and the player must be able to remove with Cmd+Z what the LLM has just added.
- Rejected: undo per author. Undoing an old change under newer ones can fail, or give a result nobody has ever seen. With a single stack the inverse of the last change always applies, because every change goes through the stack, patch replacements included.
- Undo and redo are changes in turn: they raise the version, end up in `patch_change` with `undoes` or `redoes` and are broadcast like the others. A new change empties the redo stack.
- The stack holds at most 500 entries: the oldest leave the stack but stay in the history.
- The stack is rebuilt from the database: a restart of the backend does not lose it. It lives in the rows of `patch_change` (field `stack`, see [DATABASE_SCHEMA](../DATABASE_SCHEMA.md) #patch_change), not in memory.
- Undo and redo are not optimistic: the page asks the server and shows the result when it arrives. They travel on the same channel as the changes, so they arrive after those already sent.

## Grouping

Continuous changes, such as a dragged knob or a moved module, carry a grouping key. The server merges a change into the previous one if they have the same key, the same author and the same client, if less than 800 ms have passed and if there is nothing else in between. What remains is a single undo step, with the inverse of the first and the operations of the last: keys are used only for operations that set a value, where the last one counts. While dragging, the page sends at most one update every 50 ms per key, and always the last value when the gesture ends.

## Protocol

WebSocket on `/ws/live`, authenticated by the page's cookie, with a check of the `Origin` on opening. JSON messages with a `type` field.

From the client:
- `apply`: an `id` chosen by the client (the page uses a UUID), `base_version`, `ops`, optional `coalesce_key`.
- `undo`, `redo`.
- `language`: `en` or `it`, the language of the reasons of the refusals that follow; the page sends it when the socket opens and when the user changes it.
- `init`: `patch`. Sent only if the server said the user has no live patch yet: it becomes their patch at version 0, untitled and without changes. The page sends the patch an earlier version of piezo had left in the browser, if there is one and the server accepts it, otherwise the first demo; then it removes it from the browser.
- `arrange`: an `id` chosen by the client, as for `apply`. The "Arrange modules" command: the server arranges the modules by signal flow (`backend/app/patch/arrange.py`) and applies the moves as a single change of `move_module`s, which comes back to everyone as a `change` with that `id`. If the modules are already in order it answers `reject` with an error that says so; an `id` already applied gets a `reject` with `error` `null`, like an `apply` sent again.
- `presence`: `audio` (boolean, the page's audio is on), `notes` (the MIDI notes held now, from 0 to 127, at most 128). Sent at every change of either, also when the audio goes off (`audio: false`, `notes: []`). No answer; an invalid message gets the usual `reject`.

From the server:
- `snapshot`: `version`, `patch` (or `null` if there is none yet), `can_undo`, `can_redo`, `client`, `document`. It arrives on opening, at every reconnection and, after a successful `init`, to all the user's tabs. `client` is the id the server gave to this connection (`page:…`): the page recognizes its own changes by `client` and `id`. `document` is `{id, name, dirty}`: the id and name of the open saved patch (for an untitled patch `id` is `null` and `name` the title of the demo it comes from, or `null`) and whether there are unsaved changes.
- `change`: `version`, `ops`, `kind` (`do`, `undo`, `redo`), `actor`, `client`, `client_name` (the name of the MCP client that made it, `null` for the page), the `id` of the `apply` that produced it (`null` for the page's undo and redo; for an MCP client its idempotency key with the client's prefix), `note` (the reason the MCP client gave, at most 160 characters in the user's language, `null` if missing), `can_undo`, `can_redo`, `document` as in the `snapshot`, after the change. It arrives to all the user's tabs, in the same order of versions. Changes made by the HTTP API (open, new) have `client` `null`: no tab recognizes them as its own.
- `document`: `version` (the current one of the patch, which does not change), `document` as in the `snapshot`. The document changed without a change to the patch: saved, saved as, renamed or deleted. It arrives to all the user's tabs, in the order of the changes.
- `test_note`: `note` (MIDI), `velocity`, `duration_ms`, `client_name`. An MCP client asks for a test note: the page plays it on the patch's keyboards if the audio is on. It is not a change and touches neither version nor history.
- `reject`: `id`, `error` with the message of the operation, current `version` (`null` if there is no live patch yet). Only to whoever sent the message. `id` is `null` for undo and redo with an empty stack, for an invalid `init` and for an unreadable message. `error` is `null` in one case only: an `apply` with an `id` already in the history, that is sent again after a reconnection when the server had already applied it; the `snapshot` already contains it, and the page silently takes it out of the queue.

A second `init`, from a tab that came second, gets no answer: the `snapshot` of the first has already reached that tab too.

Reconnection: the page receives a new `snapshot`, takes it as the confirmed patch and sends the changes still pending again. While the channel is closed one can keep playing and editing: changes wait in the queue, and the page shows that it is disconnected and reconnecting. It retries with waits that double from half a second to ten. If a `change` arrives with a version that does not follow the confirmed one, or that does not apply, the page closes the channel and starts again from a `snapshot`.

Close with 1008: the login session is not valid (on opening) or no longer valid. The page does not retry and goes back to the login. Logging out closes the channels of its session at once; a revocation from another process (password change or deactivation from the accounts command) or an expiry is found by the periodic check, every 30 seconds (`live_session_check_seconds`).

## HTTP API of the document

Under `/api`, with the page's cookie and the `Origin` check like the rest (unsafe requests want a JSON body, even `{}`). Errors carry a `detail` written for the user. Every write takes the user's lock until the broadcast, so pages and MCP clients see changes and documents in order (`backend/app/library/live_api.py`).

- `GET /api/live/document`: `{id, name, dirty, version}`; without a live patch `{null, null, false, 0}`.
- `POST /api/live/open`: `{patch_id}`, `{demo_id}` or `{moment_id}` (one only), optional `discard_unsaved` (`false`). The patch of a moment opens like a demo: untitled, with the moment's title (its date if it has none). Answers like `GET /api/live/document`. 409 with `detail` and `document` if there are unsaved changes and `discard_unsaved` is false; 404 for a patch, demo or moment that does not exist; 422 for a body with several sources or none.
- `POST /api/live/new`: `{demo_id?, discard_unsaved?}`. An untitled patch, empty or from the demo; 409 and 404 as above.
- `POST /api/live/save`: `{}`. Overwrites the open document; 409 if the patch is untitled.
- `POST /api/live/save-as`: `{name}`. Creates the saved patch, child of the open document, and opens it; 422 for a name that is empty or over 120 characters, 409 with a full library.
- `GET /api/live/footprints`: `{modules: {id: {width, height, inputs: {port: {x, y}}, outputs: {...}}}}`, the footprint of every module of the live patch in canvas units (px at zoom 1) and the center of every jack, from the top left corner of the module. The formula is in `backend/app/patch/footprint.py`, and `frontend/e2e/footprint.spec.ts` compares it with the page.
- `GET /api/demos`: `[{id, title, description, module_types}]`, title and description as `{en, it}`, in the order of the manifest (`patches/demos/manifest.json`).
- Library (`/api/patches`): besides list, read, create, rename and delete, `POST /api/patches/{id}/duplicate` with `{name?}` creates a copy, child of the original, with a suffix on its name if none is given. The list is ordered by last save (`updated_at`). Renaming or deleting the open document sends the `document` message to the pages; deleting it leaves the live patch untitled and with unsaved changes.

## Process

A single backend process holds the open channels and distributes the changes in memory. If the processes ever become more than one, the distribution goes through Postgres (`LISTEN/NOTIFY`), without changing the protocol.

## Tests

- The shared cases in `contracts/` cover the operations; undo, redo and grouping have their own tests on the server, with a real Postgres.
- Concurrency: two clients editing together converge on the same patch, and a group that is no longer valid is refused without touching the rest.
- Restart: undo stack and patch come back the same after a restart of the backend.
- E2E: two tabs on the same patch, a change in one is seen and heard in the other; undo from the other tab.
- Document (`backend/tests/test_documents.py`): the life cycle with save and save as, unsaved changes and the undo that clears them, an opening refused and forced, undo and redo of an opening, renaming and deleting the open document, duplicates, demos, footprints, presence and `arrange`.
