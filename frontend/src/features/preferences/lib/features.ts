// The optional features of the page: each can be turned off by the user and then disappears
// from menus, bars and panels. The list and the defaults live here; the server only keeps
// what the user changed (app/users/preferences.py).

/** An optional feature, as the Features dialog shows it. */
export interface Feature {
  id: string;
  label: string;
  description: string;
}

/** Every optional feature, in the order the dialog lists them. All on until turned off. */
export const FEATURES = [
  {
    id: "layers",
    label: "Livelli",
    description:
      "Muto, solo e Ascolta qui: senti una parte della patch mentre suona, senza cambiarla.",
  },
  {
    id: "moments",
    label: "Momenti",
    description: "Registrare quello che suoni, riascoltarlo e giudicarlo in I miei momenti.",
  },
  {
    id: "scenes",
    label: "Scene",
    description: "Valori delle manopole con un nome, da richiamare facendo scivolare le manopole.",
  },
  {
    id: "voices",
    label: "Voci",
    description:
      "Le sub-patch salvate in libreria, da inserire in una patch, aggiornare e giudicare con la musica in cui suonano.",
  },
  {
    id: "songs",
    label: "Brani",
    description: "Scrivere i brani a mano nella pagina, con timeline e piano roll, e suonarli.",
  },
  {
    id: "drafts",
    label: "Bozze",
    description:
      "Le versioni di un brano proposte da un agente, da ascoltare, scegliere e giudicare.",
  },
  {
    id: "screensaver",
    label: "Salvaschermo",
    description: "Nella vista immersiva, una scena che segue la musica quando il mouse è fermo.",
  },
] as const satisfies readonly Feature[];

/** The id of an optional feature. */
export type FeatureId = (typeof FEATURES)[number]["id"];

/** What the user changed (features by id, the drafts' novelty threshold): the server keeps it. */
export interface Preferences {
  features: Partial<Record<string, boolean>>;
  // Below it a draft is discarded when its render is measured; the server's default if absent.
  novelty_threshold?: number;
}

/** Whether a feature is on: what the user chose, else on. */
export function featureOn(preferences: Preferences | undefined, id: FeatureId): boolean {
  return preferences?.features[id] ?? true;
}
