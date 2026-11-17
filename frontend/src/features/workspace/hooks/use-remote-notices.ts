import { useEffect, useState } from "react";
import type { NotePlayer } from "../../engine/hooks/use-active-notes";
import type { PatchSession } from "../../patch/hooks/use-patch-session";
import { testNoteText } from "../../patch/lib/remote-notice";

const CHANGE_NOTICE_MS = 6000;
const NOTE_NOTICE_MS = 4000;
const UNNAMED_CLIENT = "Un client MCP";

/** What the workspace shows about an MCP client: a sentence, and whether undo applies to it. */
export interface ShownNotice {
  text: string;
  // Why the client made the change, when it said.
  note: string | null;
  undoable: boolean;
}

// What MCP clients do on the live patch, as the workspace shows it: a notice for each change
// (with undo while it is the newest change) and the test notes they ask for, played on the
// keyboard modules like a key press. A test note notice goes first: it says when the audio
// is off and the note cannot be heard.
export function useRemoteNotices(session: PatchSession, player: NotePlayer, audible: boolean) {
  const { remote, onTestNote } = session;
  const [closedChange, setClosedChange] = useState(0);
  const [note, setNote] = useState<string | null>(null);
  const remoteId = remote?.id ?? 0;

  useEffect(() => {
    if (remoteId === 0) return;
    const timer = setTimeout(() => setClosedChange(remoteId), CHANGE_NOTICE_MS);
    return () => clearTimeout(timer);
  }, [remoteId]);

  useEffect(() => {
    // Pending note-offs run on cleanup too: a note must never stay held.
    const offs = new Map<ReturnType<typeof setTimeout>, () => void>();
    let noticeTimer: ReturnType<typeof setTimeout> | undefined;
    const stop = onTestNote((message) => {
      if (audible) {
        player.noteOn(message.note, message.velocity);
        const off = () => player.noteOff(message.note);
        const timer = setTimeout(() => {
          offs.delete(timer);
          off();
        }, message.duration_ms);
        offs.set(timer, off);
      }
      setNote(testNoteText(message.client_name ?? UNNAMED_CLIENT, audible));
      clearTimeout(noticeTimer);
      noticeTimer = setTimeout(() => setNote(null), NOTE_NOTICE_MS);
    });
    return () => {
      stop();
      clearTimeout(noticeTimer);
      for (const [timer, off] of offs) {
        clearTimeout(timer);
        off();
      }
    };
  }, [onTestNote, player, audible]);

  const change = remote && remote.id > closedChange ? remote : null;
  const shown: ShownNotice | null = note
    ? { text: note, note: null, undoable: false }
    : change && { text: change.text, note: change.note, undoable: change.undoable };
  return {
    notice: shown,
    close: () => {
      setNote(null);
      setClosedChange(remoteId);
    },
    undo: () => {
      session.undo();
      setClosedChange(remoteId);
    },
  };
}
