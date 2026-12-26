// The optional features of the page: each can be turned off by the user and then disappears
// from menus, bars and panels. The list and the defaults live here; the server only keeps
// what the user changed (app/users/preferences.py).
import type { Locale, Text } from "@engine/locale";

/** An optional feature, as the Features dialog shows it. */
export interface Feature {
  id: string;
  label: Text;
  description: Text;
}

/** Every optional feature, in the order the dialog lists them. All on until turned off. */
export const FEATURES = [
  {
    id: "layers",
    label: { en: "Layers", it: "Livelli" },
    description: {
      en: "Mute, solo and Listen here: hear one part of the patch while it plays, without changing it.",
      it: "Muto, solo e Ascolta qui: senti una parte della patch mentre suona, senza cambiarla.",
    },
  },
  {
    id: "moments",
    label: { en: "Moments", it: "Momenti" },
    description: {
      en: "Record what you play, listen to it again and judge it in My moments.",
      it: "Registrare quello che suoni, riascoltarlo e giudicarlo in I miei momenti.",
    },
  },
  {
    id: "scenes",
    label: { en: "Scenes", it: "Scene" },
    description: {
      en: "Knob values with a name, to recall with the knobs gliding there.",
      it: "Valori delle manopole con un nome, da richiamare facendo scivolare le manopole.",
    },
  },
  {
    id: "voices",
    label: { en: "Voices", it: "Voci" },
    description: {
      en: "Sub-patches saved in the library, to put in a patch, update and judge with the music they play in.",
      it: "Le sub-patch salvate in libreria, da inserire in una patch, aggiornare e giudicare con la musica in cui suonano.",
    },
  },
  {
    id: "songs",
    label: { en: "Songs", it: "Brani" },
    description: {
      en: "Write songs by hand in the page, with a timeline and a piano roll, and play them.",
      it: "Scrivere i brani a mano nella pagina, con timeline e piano roll, e suonarli.",
    },
  },
  {
    id: "drafts",
    label: { en: "Drafts", it: "Bozze" },
    description: {
      en: "The versions of a song an agent proposes, to listen to, choose and judge.",
      it: "Le versioni di un brano proposte da un agente, da ascoltare, scegliere e giudicare.",
    },
  },
  {
    id: "screensaver",
    label: { en: "Screensaver", it: "Salvaschermo" },
    description: {
      en: "In the immersive view, a scene that follows the music while the mouse is still.",
      it: "Nella vista immersiva, una scena che segue la musica quando il mouse è fermo.",
    },
  },
] as const satisfies readonly Feature[];

/** The id of an optional feature. */
export type FeatureId = (typeof FEATURES)[number]["id"];

/** What the user changed (features by id, the drafts' novelty threshold): the server keeps it. */
export interface Preferences {
  features: Partial<Record<string, boolean>>;
  // Below it a draft is discarded when its render is measured; the server's default if absent.
  novelty_threshold?: number;
  // The language of the page; the browser decides while it is absent.
  language?: Locale;
}

/** Whether a feature is on: what the user chose, else on. */
export function featureOn(preferences: Preferences | undefined, id: FeatureId): boolean {
  return preferences?.features[id] ?? true;
}
