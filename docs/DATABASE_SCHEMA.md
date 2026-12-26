# Database schema

The SQLAlchemy models are in `backend/app/*/models.py`, the migrations in `backend/alembic/versions/` (`cd backend && uv run alembic history` lists them). Every entity of the user carries `user_id`: today there is one user, but the model already allows several. Two tables, `session` and `event`, are a draft: no model and no migration creates them yet.

## Conventions

- PostgreSQL with the `pgvector` extension
- PK: `id` UUID
- Timestamps: `created_at`, `updated_at`, `deleted_at` on every entity table
- Soft delete with `deleted_at`, never a hard delete; uniqueness constraints on rows that can be deleted are partial indexes (`WHERE deleted_at IS NULL`), so a deleted row does not hold its value forever
- Closed values (`actor`, `origin`) are `TEXT` with a `CHECK` constraint, not Postgres ENUMs: adding a value is a trivial migration
- Deterministic constraint names (`pk_`, `fk_`, `uq_`, `ck_`, `ix_`), from the naming convention in `backend/app/core/db.py`
- DSP blocks are not in the database: they are code in `engine/`, with their definition versioned together with the engine
- Secrets are never in clear text: passwords as argon2 hashes, OAuth codes and tokens stored as hashes
- Access that expires or is revoked uses `expires_at` and `revoked_at`, not soft delete
- The audio files of the temporary links (`audio_file`) are renders made again on request, not user data: they expire with `expires_at` and expired rows are really deleted; their token is in clear text, because it opens only the content next to it
- Technical logs such as `login_attempt` and `oauth_attempt` are an exception: no `updated_at` or `deleted_at`, and old rows are really deleted, because they are not user data but the memory of a limit

## Entities

### user

Who uses piezo. Registration is closed: accounts are created with a command, and on a self-hosted piezo the first one is created from the page, as long as the table has no row at all, deleted ones included (`backend/app/auth/first_account.py`).

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| email | TEXT | lowercase (`CHECK` constraint), unique among users not deleted |
| password_hash | TEXT | argon2 |
| display_name | TEXT | |
| preferences | JSONB | `{"features": {id: bool}}`: the optional features of the page the user turned on or off, written by `PUT /api/me/preferences` (`backend/app/users/preferences.py`). Empty until something changes: the list of features and the defaults are in the page (`frontend/src/features/preferences/lib/features.ts`), and a missing feature stays on. `novelty_threshold`, optional, is the novelty threshold of drafts, which the backend reads too (`backend/app/songs/novelty.py`, 0.12 if missing). `language`, optional, is the page's language (`en` or `it`) once the user has chosen it |

### web_session

A browser that logged in. The `piezo_session` cookie (HttpOnly, SameSite=Lax, Secure when `PUBLIC_URL` is https) carries a random 256-bit token; the database has only its SHA-256. A server-side session and not a JWT: logging out, changing the password or deactivating the user really revoke it (`backend/app/auth/sessions.py`).

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| user_id | UUID | FK user, indexed: revocations by user go through it |
| token_hash | TEXT | unique: SHA-256 of the cookie's token |
| expires_at | TIMESTAMPTZ | 30 days from the last use: the expiry slides |
| revoked_at | TIMESTAMPTZ | nullable: logout, password change, deactivated user |
| last_seen_at | TIMESTAMPTZ | updated at most every 5 minutes, together with `expires_at`, so as not to write at every request |

A session is valid if it is not revoked, not expired and its user is not deleted.

### login_attempt

The log of login attempts, the memory of the limit on failed ones (`backend/app/auth/throttle.py`): it is in the database because the process can restart or run in several copies. Beyond 5 failures per email or 20 per IP in 15 minutes, login answers 429 with `Retry-After`, before checking the password and without writing the row. A successful login resets the count of the email, not that of the IP. Every new attempt deletes the rows older than a day.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| email | TEXT | as typed, normalized; even if the user does not exist. Index with `created_at` |
| ip | TEXT | the client's address. Index with `created_at` |
| succeeded | BOOLEAN | |
| created_at | TIMESTAMPTZ | indexed, for the cleanup |

### live_patch

The live patch of a user, the one page and MCP clients change together. The backend owns it.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| user_id | UUID | FK user, unique among patches not deleted: one live patch per user |
| patch | JSONB | the complete patch, sound and layout |
| version | INT | starts at 0 and grows by one at every change; clients use it to realign |
| document_id | UUID | FK patch, nullable: the saved patch being edited, the document; empty for an untitled patch |
| saved_version | INT | nullable: the version when the patch was last saved or opened. There are unsaved changes if it differs from `version`, or if it is empty (the content is saved nowhere, for example after deleting the document) |
| title | TEXT | nullable, at most 120 characters (`CHECK` constraint): the name of an untitled patch, that is the title of the demo it was opened from; empty when there is a document, which has its own name |

A new live patch (the page's `init`, the first MCP write) starts untitled with `saved_version` 0. The migration that introduced the document left existing live patches untitled: clean if still at version 0, with unsaved changes otherwise. The document model is in [features/live-session.md](features/live-session.md) #Document.

A change locks the row (`SELECT ... FOR UPDATE`), applies the operations to the current version and writes patch, version, `patch_change` and undo stacks in the same transaction (`backend/app/patch/service.py`).

### patch_change

The history of the live patch: every group of operations with its inverse and its author. Undo and redo are changes in turn, which name the change they undo or redo. Rows are immutable, except for `stack`.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| live_patch_id | UUID | FK live_patch, together with `user_id` |
| user_id | UUID | the owner of the patch: the composite FK (`live_patch_id`, `user_id`) to `live_patch` keeps it from diverging |
| version | INT | the patch version after this change, from 1; unique per `live_patch_id`, deleted rows included: a version number is never reused |
| actor | TEXT | `user` or `llm` |
| oauth_client_id | UUID | FK oauth_client, nullable: the MCP client that made it |
| ops | JSONB | the applied operations |
| inverse | JSONB | the operations that undo it |
| undoes | UUID | FK patch_change, nullable: the change this one undoes |
| redoes | UUID | FK patch_change, nullable: the change this one redoes; never together with `undoes` |
| client | TEXT | nullable: the connection it came from, a tab of the page (`page:…`, one id per socket) or an MCP client (`oauth:<client_id>`) |
| request_id | TEXT | nullable: the `id` the page chose for its `apply`, or the idempotency key of an MCP client as `mcp:<oauth_client.id>:<key>` (for undo and redo too); unique per `live_patch_id` (partial index), so a change sent again after a reconnection or a lost response is not applied twice |
| coalesce_key | TEXT | nullable: the grouping key of continuous changes |
| stack | TEXT | nullable, `undo` or `redo` (`CHECK` constraint): the stack the change is on, if any. The only field that changes after the insert |
| note | TEXT | nullable, at most 160 characters (`CHECK` constraint): the reason the MCP client gave for the change, shown by the page and returned by `get_history` |
| document_switch | JSONB | nullable: only on changes that open a document or start a new patch, and on their undos and redos. `{"before": {"id", "clean", "title"}, "after": {"id", "title"}}`: the document before (and whether it had unsaved changes) and after, with the title of the untitled patch, so undo and redo put the document back too (`backend/app/patch/document.py`) |
| created_at | TIMESTAMPTZ | written by the backend when applying: it measures the 800 ms of the grouping |

The undo and redo stacks live here, not in memory: a restart of the backend does not lose them, and the history need not be replayed to rebuild them (`backend/app/patch/history.py`). The top of a stack is its row with the highest version, read through the partial index `ix_patch_change_stack` (`live_patch_id`, `stack`, `version`).

- A new change enters the `undo` stack and empties the `redo` stack. If it merges into the previous one (same key, actor and client, less than 800 ms, nothing in between) it stays out of the stacks: the step is the row of the first change, and undoing it applies its inverse.
- Undo applies the inverse of the top of `undo`, which leaves the stack; the row of the undo enters `redo`.
- Redo applies the inverse of the top of `redo` (the row of an undo), which leaves the stack; the row of the redo enters `undo`, with `redoes` equal to the change that undo had removed.
- The `undo` stack keeps the 500 most recent rows: the others stay in the history with an empty `stack`.

### oauth_client

An MCP client that asked for access: identified by the URL of its Client ID Metadata Document, or registered dynamically. Public clients only, with no secret (`backend/app/oauth/clients.py`).

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| client_id | TEXT | unique among clients not retired (partial index): the URL of the metadata document or the assigned id (`piezo-…`) |
| registration | TEXT | `metadata_document` or `dynamic` (`CHECK` constraint) |
| metadata | JSONB | name, redirect URIs, logo, declared `scope`, already validated; for metadata documents, the last copy read |
| metadata_expires_at | TIMESTAMPTZ | nullable, metadata documents only: when the copy must be read again, at most 60 minutes after reading |
| deleted_at | TIMESTAMPTZ | the retired client: today, a dynamic registration that has no consent after a day |

Two `/authorize` requests that read the same new document together write the same row (`INSERT … ON CONFLICT` on the partial index).

### oauth_request

An authorization request waiting for the user's decision on the consent page: `/authorize` keeps nothing in memory, so a restart does not lose it.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| request_hash | TEXT | unique: SHA-256 of the random id (256 bits) that travels in the page's URL |
| oauth_client_id | UUID | FK oauth_client |
| redirect_uri | TEXT | as presented, loopback port included: the code goes back there |
| scopes | TEXT[] | requested, with implications already expanded |
| state | TEXT | nullable, the client's, returned as it is |
| code_challenge | TEXT | PKCE S256 |
| resource | TEXT | in the server's canonical form |
| expires_at | TIMESTAMPTZ | 10 minutes |
| decided_at | TIMESTAMPTZ | nullable: approved or denied, never decided twice |

Requests expired for more than a day are deleted at every new request.

### oauth_grant

A user's consent to a client, with the permissions granted: the unit of revocation. Revoking it, from the page, from `/revoke` or because a code or a refresh token was reused, invalidates every token it produced. Every approval creates a new consent, so the same client on two computers has two consents, revoked one by one.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| user_id | UUID | FK user, indexed |
| oauth_client_id | UUID | FK oauth_client, indexed |
| scopes | TEXT[] | `patch:read`, `patch:write`, expanded: the ceiling of the tokens |
| revoked_at | TIMESTAMPTZ | nullable: deactivating the user revokes it too, in the same transaction |

### oauth_token

Authorization codes, access tokens and refresh tokens, random 256-bit values stored as hashes (`backend/app/oauth/tokens.py`).

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| grant_id | UUID | FK oauth_grant, indexed |
| kind | TEXT | `code`, `access` or `refresh` (`CHECK` constraint) |
| token_hash | TEXT | unique: SHA-256 |
| scopes | TEXT[] | those of the token: a refresh can narrow them |
| resource | TEXT | the resource it is valid for (RFC 8707): the canonical URL of the MCP server |
| code_challenge | TEXT | nullable, `code` only: PKCE S256 |
| redirect_uri | TEXT | nullable, `code` only: the token request must repeat it unchanged |
| expires_at | TIMESTAMPTZ | code 5 minutes, access 60 minutes, refresh 30 days |
| used_at | TIMESTAMPTZ | nullable: a code is valid once, a refresh token rotates once; a second use revokes the consent |
| revoked_at | TIMESTAMPTZ | nullable: earlier access tokens end with the rotation |

Every check joins token, consent, client and user: a token is valid if it is not expired (by the application's clock, never the database's `now()`) and not revoked, the consent is not revoked, the client is not retired and the user is not deactivated.

### oauth_attempt

The log of calls to the public OAuth endpoints that cost work (`authorize`, which may download a metadata document, and `register`), the memory of their limit per IP (`backend/app/oauth/throttle.py`). A refused call is not written; rows older than a day are deleted at every call.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| kind | TEXT | `authorize` or `register` (`CHECK` constraint) |
| ip | TEXT | the client's address. Index with `kind` and `created_at` |
| created_at | TIMESTAMPTZ | indexed, for the cleanup |

### patch

A patch saved in the user's library ("My patches"): a document, which the live patch opens and "Save" overwrites. The page reads and writes it through the `/api/patches` and `/api/live` API (`backend/app/library/`), an MCP client with `list_patches`, `open_patch` and `save_patch`.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| user_id | UUID | FK user, indexed among patches not deleted |
| name | TEXT | |
| graph | JSONB | the patch JSON, the contract shared with engine, UI and LLM |
| schema_version | INT | version of the format of `graph`, today 4 |
| parent_id | UUID | FK patch, nullable: the patch it derives from (family tree): the open document for "Save as", the original for "Duplicate" |
| origin | TEXT | `user` or `llm`: who saved it (`save_patch` from an MCP client is `llm`) |
| folder_id | UUID | FK patch_folder, nullable, indexed: the folder that contains it, empty outside any folder. Moving it is not a save: `updated_at` and the order of the list do not change |

The graph is checked like the patch of a `replace_patch` (schema and catalog) before it is saved. "Save" replaces it with the live patch and updates `updated_at`; renaming updates `updated_at` too. Every read filters on `user_id` and `deleted_at`, so another user's patch or a deleted one answers like one that does not exist (404). At most 500 patches per user, names up to 120 characters. The backend writes `created_at` and `updated_at` from its clock and not with `now()`, which stands still inside a transaction: the list is ordered by last save. Deleting the open document leaves the live patch untitled (`document_id` and `saved_version` empty).

### patch_folder

A folder of the library: one level only, to group saved patches (`backend/app/library/folders.py`). The page uses it through `/api/folders` and `POST /api/patches/move`, an MCP client with `save_patch` (`folder`) and `move_patches`, which create it if missing.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| user_id | UUID | FK user |
| name | TEXT | at most 60 characters, unique among the user's folders not deleted, case ignored (partial unique index on `user_id`, `lower(name)`) |

At most 100 folders per user. Deleting one (soft) takes its patches out of the folder and leaves them in the library; the name becomes free again. A folder of another user or a deleted one answers like one that does not exist (404).

### Patch version

`live_patch.patch`, `patch.graph`, `moment.patch`, the patches of the tracks in `song.document` and `song_render.document`, and the `replace_patch` operations inside `patch_change.ops` and `inverse` are patch JSON with their own `schema_version`, today 4. Every read goes through `Patch` (`backend/app/patch/schema.py`), which upgrades data of an earlier version to the current one (`migrate_patch`): a row that escaped the data migration still works. The Alembic migrations rewrite everything anyway, without changing tables.

`4169556093b0` upgrades to v2:

- the live patch and saved patches lose `layout.cables` and move to `schema_version` 2, column included;
- in the history `connect` loses `color`, `set_cable_color` disappears and the patches inside `replace_patch` move to v2. All rows stay, with version, author and undo and redo links: a change that only changed a color is left without operations and leaves the stacks, because undoing it would change nothing. Without the rewrite the backend could not read the old history (the operation models are strict), and undo, redo and `get_history` would fail;
- the downgrade goes back to v1 with colors assigned by position (cable index modulo 6): the colors chosen before and the color-only changes do not come back.

`790ec75b06e3` upgrades to v3:

- the live patch, saved patches and those of the moments move to `schema_version` 3, columns included, and every Keyboard gets `voices` 1, the voice it was playing with; the same for the patches inside `replace_patch`. The other operations do not change: `add_module` fills in the missing parameters, and v2 had no cables to parameters;
- the downgrade removes `voices` and the cables to parameters, which v2 cannot hold; in the history `set_amount` and the `connect` operations with a depth disappear, and the change that contained them leaves the stacks, because undoing it in v2 would not give back what the user had done.

`0eeaf3c3c69c` upgrades to v4 ([features/subpatch.md](features/subpatch.md)):

- every saved patch moves to `schema_version` 4, columns included, and so do the patches of the song tracks and those inside `replace_patch`; nothing else changes, because definitions, sub-patch instances and module names were born with v4;
- the downgrade removes what v3 cannot hold: the definitions, the instances with their cables and the module names; in the history the v4 operations disappear (`set_definition`, `remove_definition`, `set_label`, the operations inside a definition, `add_module` of an instance), and the change that contained them leaves the stacks.

Older code does not read the data of the newer version: migration and new code go together, as the `recreate` deploy does (migration, then start).

### moment

The unit that is heard, rendered and judged: a patch played with a sequence of notes (`backend/app/moments/`, how it works in [features/moments.md](features/moments.md)). Immutable, except for the title. It is born only from a gesture of the user in the page (`POST /api/moments`); an MCP client reads it and does not create it.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK; unique with `user_id`, target of the composite FK of `annotation` |
| user_id | UUID | FK user. Index with `created_at` among moments not deleted |
| title | TEXT | nullable, at most 120 characters (`CHECK` constraint) |
| patch | JSONB | the whole patch as it was when played, sound and layout: a snapshot, not a reference, because the live patch moves on and may never be saved, and a saved patch gets overwritten |
| schema_version | INT | version of the format of `patch`, today 4 |
| patch_id | UUID | FK patch, nullable: the document the live patch was editing, where the moment comes from |
| notes | JSONB | `[{time_s, note, velocity, duration_s}]` in order of time: start in seconds from the start of the moment, MIDI note (60 is middle C), velocity from 0 to 1, duration in seconds. At most 1000 notes |
| duration_s | DOUBLE PRECISION | from 0 excluded to 60 (`CHECK` constraint): how long the render lasts. A note held past the end is cut |
| tempo_bpm | DOUBLE PRECISION | nullable, from 20 to 400 (`CHECK` constraint): the declared tempo, if any |

The backend writes `created_at` and `updated_at` from its clock, as for `patch`: the list is in order of creation, in pages (`created_at`, `id`). At most 2000 moments per user. Deleting a moment (soft) makes its renders and judgments unreachable too.

### render

A moment rendered by an `engine.wasm`, with the features measured on the audio. One row per moment and engine version (partial unique index on `moment_id`, `engine_version`): the same engine gives the same samples, so nothing is rendered twice; the row of an older engine stays, because it is the audio the user heard when giving the judgment.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| moment_id | UUID | FK moment |
| engine_version | TEXT | SHA-256 of `engine.wasm` |
| sample_rate | INT | 48000, like the page's AudioContext |
| frames | INT | samples per channel |
| samples_sha256 | TEXT | SHA-256 of the float32 samples, left channel then right, as the identity tests compute it |
| features | JSONB | the audio features with their version (`version`), described in [features/moments.md](features/moments.md) #Features |
| features_version | INT | `FEATURES_VERSION` of `backend/app/render/features.py` when measured: the features of an old version are computed again from the saved audio |
| audio_embedding | VECTOR(512) | nullable: the CLAP embedding of the saved audio (the FLAC), of length 1 ([features/moments.md](features/moments.md) #Embedding). Null if the render was made without the model, until `python -m app.render.cli embed-missing` computes it |
| embedding_model | TEXT | nullable: the model and the export that computed it (`app.clap.EMBEDDING_MODEL`, for example `laion/clap-htsat-unfused@8fa0f1c6d043/1`). Only vectors of the same model are compared. A `CHECK` constraint wants them both null or both filled |

The `vector` extension is created by the migration of the embedding. There is no approximate index (HNSW or IVFFlat): the search reads the renders of one user, a few thousand at most with their 2000 moments, and an exact cosine scan over 4000 vectors of 512 costs 12 ms (35 ms over 20,000), without missing results. An HNSW index, with the filter by user applied afterwards, would need the iterative scan so as not to return fewer results than it should: it pays off when the rows become hundreds of thousands.

### render_audio

The audio of a render, compressed: 16-bit stereo FLAC. It is in a table apart so that reading renders and features never reads the audio; it is in Postgres so that the nightly database backup covers it without new volumes (`deploy/backup.env`). It is part of the render like a column: no `deleted_at`, it follows its render.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| render_id | UUID | FK render, unique |
| media_type | TEXT | `audio/flac` |
| content | BYTEA | the bytes of the file |
| byte_size | INT | the size, for lists that do not read `content` |

A minute of audio is a few MB at most; a moment of a few seconds, a few hundred KB.

### audio_file

An audio file behind a temporary link, for MCP clients: the render of `render_audio`, or the mix and the tracks of a song render (`song_render`). The link is `PUBLIC_URL/api/audio/<token>` and downloads without a session, with any GET. It expires after 24 hours; every new file first deletes the expired ones, and the unexpired files of a user weigh at most 1 GiB together.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| user_id | UUID | FK user |
| song_render_id | UUID | nullable, FK song_render with `ON DELETE CASCADE`, index: the song render it belongs to; null for `render_audio` |
| track_id | TEXT | nullable: the track of the song render, null for the mix |
| token | TEXT | unique: the secret part of the link (`token_urlsafe(32)`) |
| link_expires_at | TIMESTAMPTZ | expiry of the public link, even when the owner keeps the mix |
| filename | TEXT | the name of the downloaded file |
| media_type | TEXT | `audio/flac` for the mix and single renders, `audio/wav` for the float32 tracks |
| wav | BYTEA | nullable, only on new song mixes. A 24-bit WAV made from the float samples, read only on download |
| content | BYTEA | the bytes of the file |
| byte_size | INT | size of `content`. The quota also adds the length of `wav` |
| sample_rate | INT | 48000 |
| frames | INT | samples per channel |
| samples_sha256 | TEXT | SHA-256 of the float32 samples, as in `render` |
| engine_version | TEXT | SHA-256 of `engine.wasm` |
| expires_at | TIMESTAMPTZ | nullable, index with `user_id` for the quota, and alone for the cleanup: null for the mix of a kept song render, which stays with its render and does not count in the quota |

### song

A song of the user: the document with its tracks, each with its patch inside ([features/songs.md](features/songs.md)). It is created and changed by the MCP tools and by the page; every change replaces the whole document.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| user_id | UUID | FK user; partial index with `updated_at` on songs not deleted |
| title | TEXT | at most 120 characters (`CHECK` constraint) |
| document | JSONB | the document of `backend/app/songs/schema.py`; the patches of the tracks are migrated on read like every patch |
| schema_version | INT | version of the song's schema, today 1 |
| version | INT | 1 at creation, one more at every change: what `expected_version` is compared with |
| audio_embedding | VECTOR(512) | nullable: the CLAP embedding of the mix of its most recent render, the sound of the song even after the render has expired ([features/drafts.md](features/drafts.md) #Songs you can judge (G3)) |
| embedding_model | TEXT | nullable: the model that computed it |
| embedding_version | INT | nullable: the version of the song it comes from. A `CHECK` constraint wants the three all null or all filled |
| round_id | UUID | nullable, FK song_round, index: the round the song is a draft of |
| commitments | TEXT[] | what the draft commits to, one sentence per item, at most 8; empty for a song outside the rounds |
| draft_status | TEXT | nullable: `proposed`, `discarded` or `chosen` (`CHECK` constraint); filled if and only if there is a `round_id` (`CHECK` constraint) |
| discard_reason | TEXT | nullable, at most 300 characters (`CHECK` constraint): why the draft was discarded |
| novelty | DOUBLE PRECISION | nullable: 1 minus the highest likeness between its mix and the songs already made ([features/drafts.md](features/drafts.md) #Novelty (G5)); empty for a song outside the rounds or with nothing to compare with |
| nearest_song_id | UUID | nullable, FK song: the closest song already made |
| novelty_version | INT | nullable: the version of the draft that was measured |

### song_round

A round of drafts: the songs proposed together for one intent, and the one the user chose ([features/drafts.md](features/drafts.md) #Drafts (G4)). An MCP client opens it (`start_round`); the choice is made in the page.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| user_id | UUID | FK user; partial index with `created_at` on rounds not deleted |
| title | TEXT | at most 120 characters (`CHECK` constraint) |
| intent | TEXT | what the music is for, in the user's words; at most 2000 characters (`CHECK` constraint) |
| avoid | TEXT[] | what no draft must do, one sentence per item, at most 12 |
| cues | JSONB | nullable: the cue sheet of a video (fps, frames, cues), from the bridge with the video tool |
| chosen_song_id | UUID | nullable, FK song: the chosen draft |

At most 200 rounds per user. Deleting a round (soft) deletes its drafts too, except the chosen one.

### song_render

A render of a version of a song: mix and, on request, separate tracks, whose files are in `audio_file`. It is work done on request: no `deleted_at`, it expires with `expires_at` (24 hours) and expired rows are really deleted, with their files, when a new render is requested. A render the user has judged is kept: `expires_at` null, for it and for the file of its mix (at most 400 per user).

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| user_id | UUID | FK user |
| song_id | UUID | FK song; index with `song_version` to find the render of a version |
| song_version | INT | the version of the song that was rendered |
| document | JSONB | a copy of the document at that version: the song can change while it renders |
| engine_version | TEXT | SHA-256 of `engine.wasm` |
| stems | BOOLEAN | whether it also keeps a file per track |
| stems_token | TEXT | nullable, unique, token of the ZIP, valid as long as all the tracks are available |
| loop | BOOLEAN | the tail folded back onto the start; false for earlier renders |
| status | TEXT | `queued`, `rendering`, `done` or `failed` (`CHECK` constraint), index: at startup, those waiting or in progress become `failed` |
| progress | DOUBLE PRECISION | from 0 to 1 (`CHECK` constraint) |
| error | TEXT | nullable: why it failed, in words for the user |
| report | JSONB | nullable, once rendered: duration; hash, features, curve per bar, loudness (`loudness_lufs`), bands and balance warnings (`balance`) of the mix; for every track id, name, gain, pan, hash, features, level per bar, loudness and bands in the mix; the muted tracks ([features/songs.md](features/songs.md) #The render) |
| finished_at | TIMESTAMPTZ | nullable |
| expires_at | TIMESTAMPTZ | nullable, index, for the cleanup: null for a kept render |
| audio_embedding | VECTOR(512) | nullable: the CLAP embedding of the mix, once rendered; null without the model, until `embed-missing` computes it |
| embedding_model | TEXT | nullable, filled or null together with `audio_embedding` (`CHECK` constraint) |

### annotation

The user's judgment on a moment or on the render of a song, given after listening: the raw material of a personal model of taste. It is born only from the page (`POST /api/moments/{id}/annotations`, `POST /api/songs/{id}/renders/{render_id}/annotations`).

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| moment_id | UUID | nullable, composite FK (`moment_id`, `user_id`) to `moment`: the judgment belongs to the owner of the moment. Index among judgments not deleted |
| user_id | UUID | the owner of the moment or of the song |
| render_id | UUID | FK render, nullable: the render of the moment that was heard; without it, the page means the latest |
| song_render_id | UUID | nullable, FK song_render, index among judgments not deleted: the song render that was heard, kept from then on. A `CHECK` constraint wants exactly one of `moment_id` and `song_render_id` filled |
| valence | DOUBLE PRECISION | nullable, from -1 (unpleasant, sad) to 1 (pleasant) (`CHECK` constraint) |
| arousal | DOUBLE PRECISION | nullable, from -1 (calm) to 1 (agitated) (`CHECK` constraint) |
| words | TEXT[] | free words, lowercase and without repetitions; at most 12, of 40 characters |
| note | TEXT | nullable, at most 500 characters (`CHECK` constraint) |

A `CHECK` constraint forbids the empty judgment: at least one of valence, arousal, words and note.

### session

Draft, not built. A working session with the LLM.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| user_id | UUID | FK user |
| title | TEXT | nullable |

### event

Draft, not built. What happens in a session with the LLM outside the live patch, which has its own history in `patch_change`: renders, judgments, proposals.

| Field | Type | Notes |
|-------|------|-------|
| id | UUID | PK |
| session_id | UUID | FK session |
| actor | TEXT | `user` or `llm` |
| action | TEXT | e.g. `render`, `annotate` |
| target_type | TEXT | `patch`, `moment`, ... |
| target_id | UUID | |
| payload | JSONB | detail of the action |

## Relations

- `user` 1-N `web_session`
- `user` 1-N `audio_file`
- `user` 1-N `song`, `song` 1-N `song_render`, `song_render` 1-N `audio_file` (the mix and the tracks)
- `user` 1-N `song_round`, `song_round` 1-N `song` (via `round_id`: its drafts), `song` 1-N `song_round` (via `chosen_song_id`)
- `user` 1-1 `live_patch`, `live_patch` 1-N `patch_change`, `patch` 1-N `live_patch` (via `document_id`: the open document)
- `user` 1-N `oauth_grant`, `oauth_client` 1-N `oauth_grant`, `oauth_grant` 1-N `oauth_token`
- `oauth_client` 1-N `oauth_request`, `oauth_client` 1-N `patch_change`
- `user` 1-N `patch`
- `patch` 1-N `patch` (via `parent_id`): family tree
- `user` 1-N `patch_folder`, `patch_folder` 1-N `patch` (via `folder_id`, optional)
- `user` 1-N `moment`, `patch` 1-N `moment` (via `patch_id`, optional: the document of origin)
- `moment` 1-N `render` (one per engine version), `render` 1-1 `render_audio`
- `moment` 1-N `annotation`, `render` 1-N `annotation` (the render that was heard), `song_render` 1-N `annotation`
- Draft: `user` 1-N `session`, `session` 1-N `event`

## Migrations

In `backend/alembic/versions/`, with Alembic in async mode: `make db-migrate` applies them, `make db-revision msg="..."` generates a new one from the models. A test takes them up, down and up again, and checks that the models leave nothing to generate.
