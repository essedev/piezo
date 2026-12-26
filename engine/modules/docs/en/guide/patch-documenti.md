# Patches and documents
opening, saving and going back

What you see on the canvas is the open patch. As in a text editor, you open a document, change it and save it; every change can be undone.

## The main menu

After you log in you reach the main menu, which you can open again from the File menu or with ⌘O. There you find:

- **Open patch**: the one you are working on, with **Resume** to go back to it.
- **My patches**: the patches you have saved, to open, rename, duplicate or delete. **New folder** groups them: **Move**, on a patch, puts it in a folder or takes it out. A folder opens and closes when you click its name; deleting it does not delete its patches, which go back outside the folders.
- **New patch**: an empty patch or one of the demos, each with a line on what it teaches.
- **Songs**, **Drafts** and **My moments**: the music you have written, the versions an agent proposed and what you recorded while playing.

## Saving

The shortcuts are written as on a Mac: on Windows and Linux, use Ctrl instead of ⌘.

- **Save** (⌘S) overwrites the open patch. A new patch has no name yet: the first time, Save asks for one.
- **Save as** (⇧⌘S) creates a new one with the name you choose, and from then on you work on that. The patch you started from stays as it was.
- **Duplicate** and **Rename** are in the File menu; **Export** downloads the patch as a JSON file, **Import** opens it again from a file.

Next to the name of the patch, at the top, an orange dot and the words **not saved** tell you there are changes to save. If you open another patch before saving, piezo asks whether to save them.

## Undoing

**Undo** (⌘Z) takes back the last change, **Redo** (⇧⌘Z) puts it back. Opening a patch or a demo is a change too: if you regret it, ⌘Z takes you back to the one before.

There is a single stack of changes, shared with Claude: Undo takes back the last one, whoever made it. [Working with Claude](claude) explains it.

## Where they live

Patches live on the server, tied to your account: you find them from any computer. The open patch stays open even if you close the page, with its unsaved changes.
