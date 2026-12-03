// The typed client of the library of voices (docs/features/subpatch.md #Libreria delle voci):
// the saved patches that can enter a patch as sub-patches, with their taste.
import type { Patch } from "@engine/patch";
import { apiCall } from "../../../lib/api-client";

/** What the user thought of the music a voice played in. */
export interface VoiceTaste {
  judged: number;
  // Judgments with a positive valence.
  liked: number;
  valence: number | null;
  arousal: number | null;
  words: string[];
}

/** A voice of the library: its saved patch whole, its jacks and knobs by id, its taste. */
export interface LibraryVoice {
  id: string;
  name: string;
  patch: Patch;
  inputs: string[];
  outputs: string[];
  knobs: string[];
  taste: VoiceTaste;
}

/** The user's voices, the most liked first. */
export function fetchVoices(): Promise<LibraryVoice[]> {
  return apiCall("/api/voices");
}
