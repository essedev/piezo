import { createContext, useContext } from "react";

/** What a display module shows right now, written by the audio thread; null without audio. */
export type DisplayReader = (moduleId: string) => Float32Array | null;

// The page's audio engine reads the pictures; the canvas only draws them. Absent while the
// audio is off.
export const DisplayContext = createContext<DisplayReader | null>(null);

/** The reader of the display modules' pictures, null while the audio is off. */
export function useDisplayReader(): DisplayReader | null {
  return useContext(DisplayContext);
}
