# Roadmap

## Perimeter

piezo is a modular synth for instrumental electronic music (electronica, soundtracks, techno, ambient), with an agent as collaborator. Outside the perimeter: voice, samples, recording of instruments, mixing and mastering as in a DAW. Songs with voice and acoustic instruments are another product (samples, external generative models, mixing and mastering).

## Current state

Online at https://synth.esse.dev, with MCP on `/mcp` behind OAuth 2.1, and installable by anyone ([SELF_HOSTING](SELF_HOSTING.md)). A patch can be played, edited with an agent and saved as a document; it can be structured with sub-patches, voices and scenes; moments are recorded, rendered, measured and judged; songs are composed by MCP clients or by hand in the page, rendered with a measured mix and exported.

The diagnosis of December 3, 2026 ([concept](concepts/concept-d-musica.html), in Italian) was that piezo could produce a song but could not choose what to produce. The work that followed was ordered in three waves, each closed by a real proof. The code of all three is done ([CYCLES](CYCLES.md) #Cycle 10, #Cycle 11, #Cycle 12); what is left needs the user's ear. The next code milestone is not chosen: it is picked from the [BACKLOG](BACKLOG.md).

## Next milestones

- [ ] **Wave 1, taste**
  - [ ] G1: thirty moments judged by ear by the user, from the demos, the generative patches and the kit of the teaser
  - [ ] The proof (`experiments/teaser-round/compose.py`): listening to the three drafts against the music the video was made with, choosing and judging one in the page, tuning the novelty threshold (0.12, never tuned). A first listening, on December 4, found them full of bass and low in volume: `balance.py` makes balanced copies next to the first ones
- [ ] **Wave 2, structure of patches**: listening to the two mixes of the proof (`experiments/patch-test-voices/compose.py`)
- [ ] **Wave 3, comfort of production**: writing a song by hand in the page and listening to it
- [ ] **Manual tests**: M5 in production ([features/moments.md](features/moments.md) #Manual test), M4 with a real Claude Code ([features/mcp.md](features/mcp.md) #Connecting a client), detaching cables by the plug with mouse and trackpad, a real MIDI keyboard
