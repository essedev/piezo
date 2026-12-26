// The typed client of the library of voices (docs/features/subpatch.md #Libreria delle voci):
// the factory's and the saved patches that can enter a patch as sub-patches, with their taste.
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

/** What piezo says of a voice of its own. */
export interface FactoryFacts {
  role: string;
  description: { en: string; it: string };
  polyphony: number;
  // The notes it is made for; null when the pitch does not matter.
  low: number | null;
  high: number | null;
  tags: string[];
}

/** A voice of the library: its patch whole, its jacks and knobs by id, its taste. */
export interface LibraryVoice {
  id: string;
  name: string;
  patch: Patch;
  inputs: string[];
  outputs: string[];
  knobs: string[];
  taste: VoiceTaste;
  // Null for a voice the user saved.
  factory: FactoryFacts | null;
}

/** A voice between a keyboard and a speaker, ready for a song's track. */
export interface Instrument {
  name: string;
  patch: Patch;
}

/** The user's voices and the factory's, the most liked first. */
export function fetchVoices(): Promise<LibraryVoice[]> {
  return apiCall("/api/voices");
}

/** A voice as the patch of a track. */
export function fetchInstrument(voiceId: string): Promise<Instrument> {
  return apiCall(`/api/voices/${encodeURIComponent(voiceId)}/instrument`);
}
