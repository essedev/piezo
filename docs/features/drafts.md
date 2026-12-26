# Drafts and taste

Built in wave 1: G2 (measurements over time, in [moments](moments.md) #Measurements over time), G3 (songs you can judge), G4 (drafts with commitments), G5 (novelty) and M1 (bridge with a video tool). What is still open, the judged moments of G1 and the listening of the proof, is in the [ROADMAP](../ROADMAP.md).

The first song an agent wrote for a video teaser, judged "sounds like Claude", had bells and arpeggios with echo, a bright major palette, a riser on every cut, everything on the grid. What unblocked it was three drafts, each committed to a genre, and the user's choice. This is the process piezo holds; the [concept](../concepts/concept-d-musica.html) (in Italian) has the diagnosis and the mockups.

An MCP client (Claude Code) composes; piezo stores drafts, commitments, judgments and measures, and discards by itself what is too close to what was already made. An LLM inside piezo arrives only when the page has to propose drafts without a connected agent ([BACKLOG](../BACKLOG.md) #Creating with the LLM).

## The loop

1. The user gives an intent: what is needed (duration, cues of a video, character) and what to avoid.
2. The agent opens a round and proposes several drafts, each with different declared commitments (a genre, a tempo, a palette, a rule), so they diverge by construction and not by chance.
3. piezo renders every draft, measures its features, its curve per bar and its embedding, and compares it with the songs already made: below the novelty threshold the draft is discarded by itself, with the reason.
4. The user listens to the remaining drafts in the page, chooses one and judges it on the plane (valence and arousal, words). The judgment enters the library of taste, and the judged render is kept.
5. At the next round the agent reads past judgments and songs (`list_songs`, `search_songs`, `list_moments`) before proposing.

## Songs you can judge (G3)

- **Judgment.** The same as for moments (valence, arousal, words, note), given from the page on a render of a song. An MCP client reads it and does not write it: it is the user's gesture, as for moments.
- **The judged render is kept.** Song renders expire in a day; one that is judged (or chosen in a round) becomes kept: the row and the mix in FLAC and WAV stay available to the owner until the song is deleted. The separate tracks and all the public links still expire after a day. The judgment is about the audio that was heard, as for moments.
- **Embedding.** Every finished render carries the CLAP embedding of the mix, computed like that of a moment (windows of 10 s, averaged). The song keeps the embedding of its most recent render with the version it comes from, so the likeness to songs already made holds even after the render has expired.
- **Where.** `backend/app/songs/taste.py` (judgments, kept renders, likeness), `router.py` (page API, [songs](songs.md) #Page API), the embedding at the end of the render in `render.py`; `search_songs` and the judgments in `list_songs` and `get_song` for MCP clients.
- **One table of judgments.** `annotation` judges a moment or a song render (exactly one of the two): the user's taste is one, and an agent looking for examples reads it in one place, with the same shape. Rejected: a table of its own for songs, which would have duplicated shape, cleaning of the words and constraints.
- **Likeness.** Between audio and audio, not between text and audio: the CLAP similarity with a text depends a lot on how the text is written (the same sound measures 0.13 as "cinematic impact hit" and 0.31 as "crash cymbal and bass drum hit"). Closeness to a written intent remains a hint.

## Drafts (G4)

- A **round** collects the drafts proposed together for the same intent: title, intent in words, constraints (what to avoid), optional cues (M1), the chosen draft.
- A **draft** is a song with the round it belongs to and its commitments, short sentences that say what it binds itself to ("filter house at 122 BPM, no melody above the bass"). A chosen draft remains a song like the others; its siblings stay in the round.
- States: proposed, discarded (with the reason: by novelty or by the agent), chosen. A discarded draft can be chosen all the same: the last word is the user's. Choosing another draft brings the previous one back to proposed.
- **Limits.** At most 8 drafts per round and 200 rounds per user; commitments and things to avoid are sentences of at most 200 characters, 8 commitments and 12 things to avoid; the intent at most 2000 characters.
- **MCP.** `start_round` opens the round (title, intent, what to avoid, optional cues); `create_song` with `round_id` and `commitments` writes a draft; `discard_draft` discards a draft with the reason; `list_rounds` and `get_round` read the rounds, with the state of every draft, the measures of its last render and the judgments. The server's instructions ask for drafts instead of a single song only when the user asks for new music, and name the clichés to avoid.
- **Page.** "Drafts" in the main menu (a feature that can be turned off) lists the rounds, the most recent first, with "to choose" or "chosen"; `/bozze/<id>` shows the intent, what to avoid and a card per draft (commitments, state and reason, tempo, duration, measures in words, the mix to listen to). "Export audio" also starts the render of a draft that has no audio yet and downloads mix, loop and tracks as on the [song page](songs.md). "Choose this draft" opens the judgment, and saving it judges the render that was heard, keeps it and marks the choice. The page reads the round again every 10 seconds, because the agent may still be adding drafts. "Delete the round" removes the round and its drafts, except the chosen one, which stays among the songs.
- **API.** Under `/api/rounds` (`backend/app/songs/rounds_router.py`): `GET /api/rounds`, `GET /api/rounds/{id}` (the drafts like the songs of `GET /api/songs`, plus commitments, state and reason), `POST /api/rounds/{id}/choose` (`song_id`, `render_id` and the judgment; 422 if empty, 404 for a song outside the round), `DELETE /api/rounds/{id}`. Service in `backend/app/songs/drafts.py`, tools in `backend/app/mcp/draft_tools.py`, page in `frontend/src/features/drafts/`.

## Novelty (G5)

The novelty of a draft is 1 minus the highest likeness between its mix and the songs already made: those outside the rounds and the chosen drafts, never its siblings in the round nor drafts nobody chose, always between embeddings of the same model. It is measured when the render of the most recent version finishes (`backend/app/songs/novelty.py`, called by `render.py`), and stays on the song with the closest song and the version measured. Below the threshold a draft that is still proposed is discarded by itself, with the reason (which song it is too close to, and the likeness); with no songs made yet, novelty stays empty.

The threshold is the user's: `novelty_threshold` in the account's preferences (`PUT /api/me/preferences`), 0.12 if never changed. It is tuned on the round's page by listening to the discarded drafts; it applies to the measures of later renders, and neither reopens nor discards drafts already measured. `get_round` reports it, with the novelty and the closest song of every draft.

## Bridge with a video tool (M1)

A video tool exports the cues of a composition (frames, kind, label, fps, duration) in a generic format; piezo takes them as the intent of a round, picks a tempo that puts the accents on the beat, and after the render measures the onsets of the mix against the cues: for every accent cue the closest onset and the offset in milliseconds. The video tool uses the FLAC and has its own test that fails if an accent is out of tolerance.

- **The cue sheet** (`backend/app/songs/cues.py`): `{fps, frames, cues: [{frame, kind, label}]}`; a frame can fall halfway (the accent of a cut is often in the middle of a transition), `kind` is free. A sheet with accents is judged on its accents, one with cuts alone on its cuts; the rest is reported. At most 200 cues. `start_round` keeps it with the intent. A client may write the times in seconds instead (`{length_s, cues: [{time_s, kind, label}]}`, `CueSheetInput`): piezo turns them into frames.
- **The tempo** (`fit_tempo`, a read): up to five tempos, at least 3% apart, that put the accents and the cuts (or the `kinds` asked for) closest to a beat (or to an eighth or a sixteenth with `subdivision`), with the phase of the grid (`phase_beats`: the music is written at phase plus k beats from the start of the song), the distance of the worst cue and the position of every fitted cue in beats (`cue_beats`); the answer lists the cues it `ignored`. The agent thus writes the hits as notes on the grid. The phase is needed: a song counts beats from 0, but the accents of a video almost never fall on a grid that starts from 0 (on the teaser used as proof, without phase the best tempo between 80 and 135 BPM misses an accent by 211 ms). With `free_phase` false the grid stays on beat 0.
- **The check** (`cue_check`): for every cue the closest onset of the mix (`attack.onset_times_s`, [moments](moments.md) #Measurements over time) and the offset in ms, positive if the sound comes late; accents pass if they fall within half a frame. `get_round` reports it for every draft of a round with cues, `render_song` and `get_song_render` with `cues` for any song, with the tracks that start on each cue (on a steady beat the mix always has something nearby, a track says what); the page says for every draft whether the accents are hit and by how much the worst one misses.
