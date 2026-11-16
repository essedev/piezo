import type { Patch } from "@engine/patch";
import type { EngineModule } from "../../../audio/engine-module";
import { useActiveNotes } from "../../engine/hooks/use-active-notes";
import { useAudioEngine } from "../../engine/hooks/use-audio-engine";
import { useComputerKeyboard } from "../../input/hooks/use-computer-keyboard";
import { useMidiInput } from "../../input/hooks/use-midi-input";

// The audio engine following the patch, and the inputs that play it.
export function usePlayback(engine: EngineModule, patch: Patch) {
  const { state: audio, start, stop } = useAudioEngine(engine, patch);
  const running = audio.status === "running" ? audio.audio : null;
  const { active, player } = useActiveNotes(running);
  const { octave } = useComputerKeyboard(player);
  const midi = useMidiInput(player);
  return { audio, start, stop, running, active, player, octave, midi };
}
