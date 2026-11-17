import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { NotePlayer } from "../../engine/hooks/use-active-notes";
import { MomentRecorder, type Recording } from "../lib/recorder";

/** Seconds a capture lasts unless the user says otherwise. */
export const CAPTURE_DEFAULT_S = 8;

/** A moment waiting to be saved: the notes played, or a capture of the patch on its own. */
export interface PendingMoment {
  recording: Recording;
  capture: boolean;
  // The live patch's version when the recording ended: the moment is that patch.
  version: number;
}

const TICK_MS = 200;

/**
 * Records the notes the user plays on the computer keyboard and on MIDI: `player` is what the
 * inputs play through, the same notes go to the recorder while it runs. Stops by itself at the
 * longest moment; what it recorded waits in `pending` for the save dialog.
 */
export function useMomentRecorder(inner: NotePlayer, version: number) {
  const recorder = useRef<MomentRecorder | null>(null);
  const versionRef = useRef(version);
  const [recording, setRecording] = useState(false);
  const [elapsed, setElapsed] = useState(0);
  const [pending, setPending] = useState<PendingMoment | null>(null);

  useEffect(() => {
    versionRef.current = version;
  }, [version]);

  const player = useMemo<NotePlayer>(
    () => ({
      noteOn(note, velocity) {
        inner.noteOn(note, velocity);
        recorder.current?.noteOn(note, velocity, performance.now());
      },
      noteOff(note) {
        inner.noteOff(note);
        recorder.current?.noteOff(note, performance.now());
      },
      allNotesOff() {
        inner.allNotesOff();
      },
    }),
    [inner],
  );

  const stop = useCallback(() => {
    const active = recorder.current;
    if (!active) return;
    recorder.current = null;
    setRecording(false);
    setPending({
      recording: active.stop(performance.now()),
      capture: false,
      version: versionRef.current,
    });
  }, []);

  useEffect(() => {
    if (!recording) return;
    const timer = setInterval(() => {
      const active = recorder.current;
      if (!active) return;
      const now = performance.now();
      setElapsed(active.elapsed(now));
      if (active.full(now)) stop();
    }, TICK_MS);
    return () => clearInterval(timer);
  }, [recording, stop]);

  return {
    player,
    recording,
    elapsed,
    pending,
    start: () => {
      recorder.current = new MomentRecorder();
      setElapsed(0);
      setPending(null);
      setRecording(true);
    },
    stop,
    // A moment without notes: what the patch does by itself, for as long as the user says.
    capture: () =>
      setPending({
        recording: { notes: [], elapsed_s: 0, proposed_s: CAPTURE_DEFAULT_S, dropped: 0 },
        capture: true,
        version: versionRef.current,
      }),
    discard: () => setPending(null),
  };
}

/** The recorder as the bar, the menus and the save dialog use it. */
export type MomentRecorderState = ReturnType<typeof useMomentRecorder>;
