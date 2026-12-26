# Working with Claude
building sounds together with an LLM

piezo is made to be played by an LLM such as Claude too. Claude works on the same patch you have open: every change it makes appears on the canvas and is heard at once, as if you had made it.

## How it connects

Claude talks to piezo through MCP, a protocol that lets an assistant use external tools. In Claude Code you add piezo as an MCP server, with the address of this page followed by `/mcp`; at the first connection a piezo page opens and asks for your consent. In the Connections menu, **Connected clients** lists who has access and lets you revoke it.

## What it can do

- Read the patch, the module catalog and the Studio pages, the same ones you read.
- Add and remove modules, connect and disconnect cables, turn knobs, arrange the modules.
- List your patches and the demos, open one, save when you ask.
- Compose songs with several tracks, or propose several versions for you to choose from in **Drafts**.
- Check the patch without hearing it, to find what would keep it silent.
- Render the patch with the same engine as the browser and measure it: volume, brightness, roughness, attack, pitch, key, tempo.
- Read your saved moments and the judgments you gave them, to understand what you hear in a sound.
- Know whether the audio is on and which notes you are holding, and play a test note on the Keyboard.

Claude does not listen as you do: the audio plays only in your browser, and Claude knows the sound only through the measurements of the render. After a change it asks you what you hear, and your ear decides. Saving a moment and judging it is up to you: Claude reads moments, it does not create them.

## The note on changes

Every change Claude makes appears at the bottom with the name of the client, what it did and a short sentence on why, for example "Claude Code added Crystal". That way you know what changed without reading the conversation.

## Undoing

As long as its change is the last one, the notice has an **Undo** button. Otherwise there is ⌘Z: there is a single stack of changes, shared between you and Claude, and Undo takes back the last one whoever made it. Claude can undo too, but it is told not to touch your work unless you ask. See also [Patches and documents](patch-documenti).
