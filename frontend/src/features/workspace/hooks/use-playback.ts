import type { Patch } from "@engine/patch";
import type { EngineModule } from "../../../audio/engine-module";
import { useActiveNotes } from "../../engine/hooks/use-active-notes";
import { useAudioEngine } from "../../engine/hooks/use-audio-engine";
import type { Glide } from "../../patch/lib/live-session";
import { useComputerKeyboard } from "../../input/hooks/use-computer-keyboard";
import { useMidiInput } from "../../input/hooks/use-midi-input";
import { useMomentRecorder } from "../../moments/hooks/use-recorder";

// The audio engine following the patch, and the inputs that play it. The computer keyboard and
// MIDI play through the moment recorder, which hears their notes while it records; `version` is
// the live patch's, which a recorded moment belongs to.
export function usePlayback(
  engine: EngineModule,
  patch: Patch,
  version: number,
  glide: Glide | null = null,
) {
  const { state: audio, start, stop, ensure } = useAudioEngine(engine, patch, glide);
  const running = audio.status === "running" ? audio.audio : null;
  const { active, player } = useActiveNotes(running);
  const recorder = useMomentRecorder(player, version);
  const { octave } = useComputerKeyboard(recorder.player);
  const midi = useMidiInput(recorder.player);
  return { audio, start, stop, ensure, running, active, player, octave, midi, recorder };
}
