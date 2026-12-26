// The features of a render in the user's words: a word for each quality and the measure behind
// it. The thresholds follow the ranges in docs/features/moments.md #Features; the words are a
// reading aid, the numbers stay next to them.
import type { Features } from "./api";

/** One line of the measures: what it is, the word for it, the number behind it. */
export interface Measure {
  label: string;
  value: string;
  detail: string | null;
}

const number = (digits: number) =>
  new Intl.NumberFormat("it-IT", { maximumFractionDigits: digits, minimumFractionDigits: 0 });
const int = number(0);
const one = number(1);

const NOTE_NAMES: Record<string, string> = {
  C: "Do",
  D: "Re",
  E: "Mi",
  F: "Fa",
  G: "Sol",
  A: "La",
  B: "Si",
};

/** A note name of the backend (A3, C#4) in Italian (La3, Do#4); middle C is Do4. */
export function italianNote(name: string): string {
  const match = /^([A-G])(#?)(-?\d+)?$/.exec(name);
  if (!match) return name;
  return `${NOTE_NAMES[match[1]]}${match[2]}${match[3] ?? ""}`;
}

/** The key of a render in words, or null when there is none to tell. */
export function keyName(mode: Features["mode"]): string | null {
  if (mode.tonic === null) return null;
  const tonic = italianNote(mode.tonic);
  if (mode.mode === null) return `centrato su ${tonic}`;
  return `${tonic} ${mode.mode === "major" ? "maggiore" : "minore"}`;
}

function brightness(hz: number): string {
  if (hz < 500) return "scuro";
  if (hz < 1500) return "medio";
  if (hz < 3000) return "brillante";
  return "molto brillante";
}

function roughness(value: number): string {
  if (value < 0.08) return "liscio";
  if (value < 0.2) return "un po' ruvido";
  if (value < 0.35) return "ruvido";
  return "molto ruvido";
}

function attack(ms: number): string {
  if (ms < 10) return "secco";
  if (ms < 60) return "deciso";
  if (ms < 200) return "morbido";
  return "lento";
}

// Below this margin over the other mode, the key is a guess worth flagging.
const UNSURE_KEY = 0.2;

const TEMPO_SOURCE = { moment: "dichiarato", notes: "dalle note", audio: "dall'audio" } as const;

/** Every measure of a render, in order, for the moment's page. */
export function describeFeatures(f: Features): Measure[] {
  if (f.level.silent) {
    return [{ label: "Volume", value: "silenzio", detail: "niente sopra -60 dBFS" }];
  }
  const clipped = f.level.clipped_ratio > 0.001;
  const measures: Measure[] = [
    {
      label: "Volume",
      value: clipped ? "satura" : `${int.format(f.level.rms_dbfs)} dBFS`,
      detail: `medio ${one.format(f.level.rms_dbfs)} dBFS, picco ${one.format(f.level.peak_dbfs)} dBFS${
        clipped ? `, ${one.format(f.level.clipped_ratio * 100)}% dei campioni al massimo` : ""
      }`,
    },
  ];
  const { centroid_hz } = f.brightness;
  if (centroid_hz !== null) {
    measures.push({
      label: "Brillantezza",
      value: brightness(centroid_hz),
      detail: `baricentro dello spettro ${int.format(centroid_hz)} Hz`,
    });
  }
  if (f.roughness.value !== null) {
    measures.push({
      label: "Ruvidità",
      value: roughness(f.roughness.value),
      detail: `${number(2).format(f.roughness.value)} (0 liscio, 0,5 un dente di sega grave)`,
    });
  }
  if (f.attack.attack_ms !== null) {
    measures.push({
      label: "Attacco",
      value: attack(f.attack.attack_ms),
      detail: `${int.format(f.attack.attack_ms)} ms, su ${f.attack.onsets} attacchi`,
    });
  }
  measures.push({
    label: "Altezza",
    value: f.register.pitch_name ? italianNote(f.register.pitch_name) : "nessuna sola",
    detail:
      f.register.pitch_hz !== null
        ? `${one.format(f.register.pitch_hz)} Hz`
        : "un accordo, un rumore o un suono senza altezza",
  });
  const { clarity } = f.mode;
  measures.push({
    label: "Tonalità",
    value: keyName(f.mode) ?? "non definita",
    // Few notes fit more than one key: a low margin over the other mode says so.
    detail:
      f.mode.mode !== null && clarity !== null
        ? `chiarezza ${number(2).format(clarity)}${clarity < UNSURE_KEY ? ", incerta" : ""}`
        : null,
  });
  if (f.tempo.bpm !== null && f.tempo.source !== null) {
    measures.push({
      label: "Tempo",
      value: `${int.format(f.tempo.bpm)} BPM`,
      detail: TEMPO_SOURCE[f.tempo.source],
    });
  }
  return measures;
}

/** The two or three words that sum a render up in the library list. */
export function featureTags(f: Features): string[] {
  if (f.level.silent) return ["silenzio"];
  const tags: string[] = [];
  if (f.brightness.centroid_hz !== null) tags.push(brightness(f.brightness.centroid_hz));
  if (f.roughness.value !== null) tags.push(roughness(f.roughness.value));
  const key = keyName(f.mode);
  if (key && f.mode.mode !== null) tags.push(key);
  return tags;
}
