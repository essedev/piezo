import type { AudioEngine } from "../../../audio/audio-engine";
import { useListeningSlot } from "../../engine/hooks/use-listening-slot";
import { ListeningContext } from "../hooks/listening";

/**
 * One render or song plays at a time in the whole page, on its AudioContext: the audio engine
 * starts if it is off (the click on play is the gesture the browser wants), and the live patch is
 * faded out meanwhile.
 */
export function ListeningProvider({
  ensureEngine,
  children,
}: {
  ensureEngine: () => Promise<AudioEngine | null>;
  children: React.ReactNode;
}) {
  const listening = useListeningSlot(ensureEngine);
  return <ListeningContext value={listening}>{children}</ListeningContext>;
}
