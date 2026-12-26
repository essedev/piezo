# Decisions

Lasting decisions with a rejected alternative that are not among the [Key decisions of ARCHITECTURE](ARCHITECTURE.md#key-decisions), numbered so they can be cited as `#N`. An amended decision is rewritten in place.

## 1. Changes apply to the current version of the patch

Active, M3. The server applies every group of operations to the patch as it is, even if the client had seen an earlier version, and refuses it only if it is not valid there. Rejected: refusing on a version mismatch, which with an agent and a player at work together would turn knobs back under the player's fingers. An MCP client that wants the strict comparison asks for it with `expected_version`. Rules in [features/live-session.md](features/live-session.md) #Concurrency: applied to the current version.

## 2. One undo stack per patch, shared by all authors

Active, M3. Undo removes the last change, whoever made it, so the player can remove with Cmd+Z what the LLM has just added. Rejected: undo per author, because undoing an old change under newer ones can fail or give a result nobody has ever seen. Details in [features/live-session.md](features/live-session.md) #Undo and redo.

## 3. The authorization server is written on FastAPI

Active, M4. Rejected: the authorization server kit of the MCP SDK, which publishes only authentication methods with a secret, does not know Client ID Metadata Documents, leaves `iss` out of error responses and `scope` out of the 401, and compares loopback redirects with their port. To be looked at again if the kit covers these cases. Requirements in [features/mcp.md](features/mcp.md) #Authorization.

## 4. Strict tool arguments, and shortcuts only where a model gets it wrong

Active, M4. An unknown argument is an error, because a model that misspells one must find out instead of getting a result other than the one it asked for. Tools do not duplicate the operations: `add_module` exists because the free id and the free position are what a model gets wrong. A new shortcut needs a reason of the same kind. Details in [features/mcp.md](features/mcp.md) #Tools.

## 5. A saved patch carries every parameter

Active, M2. A default changed in the catalog must not change how old patches sound, so the patch holds the value of every parameter of every module. Consequence: a new parameter on an existing module makes saved patches invalid and needs a new version of the patch schema, which is why a new capability often arrives as a new module. Rejected: storing only the values that differ from the defaults. Rules in [CONVENTIONS.md](CONVENTIONS.md) #General.

## 6. Fixed internal blocks of 32 samples, feedback one block late

Active, M1. The engine works in internal blocks of 32 samples whatever the buffer of its host, and a feedback path is always one block late, so the output does not depend on the host. Rejected: following the host's buffer, with which the same patch would sound different in the browser and in the backend. Rules in [CONVENTIONS.md](CONVENTIONS.md) #Engine (C++ and Faust).

## 7. One table of judgments for moments and song renders

Active, G3. `annotation` judges exactly one of the two: the user's taste is one, and an agent looking for examples reads it in one place. Rejected: a table of its own for songs, which would have duplicated shape, cleaning of the words and constraints. Details in [features/drafts.md](features/drafts.md) #Songs you can judge (G3).

## 8. Novelty and likeness compare audio with audio

Active, G5. The distance of a draft from the songs already made is measured between the CLAP embeddings of the mixes. The closeness to a written intent remains a hint, because it depends on how the text is written: the same sound measures 0.13 or 0.31 with two fair descriptions. Rejected: discarding drafts by their distance from the intent. Details in [features/drafts.md](features/drafts.md) #Novelty (G5).

## 9. Exact vector search, without an approximate index

Active, M5. The search reads the renders of one user, a few thousand at most: an exact scan costs milliseconds and misses nothing. Rejected: HNSW, which with the filter by user applied afterwards would return fewer results than it should. To be looked at again at hundreds of thousands of rows. Measurements in [DATABASE_SCHEMA.md](DATABASE_SCHEMA.md) #render.
