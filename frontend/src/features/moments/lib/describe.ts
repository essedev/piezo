// The features of a render in the user's words: a word for each quality and the measure behind
// it. The thresholds follow the ranges in docs/features/moments.md #Features; the words are a
// reading aid, the numbers stay next to them.
import { read, say, type Text } from "@engine/locale";
import { formatNumber } from "../../../lib/locale";
import { readNote } from "../../../lib/notes";
import type { Features } from "./api";

/** One line of the measures: what it is, the word for it, the number behind it. */
export interface Measure {
  label: string;
  value: string;
  detail: string | null;
}

const number = (digits: number) => (value: number) =>
  formatNumber(value, { maximumFractionDigits: digits, minimumFractionDigits: 0 });
const int = number(0);
const one = number(1);

/** The key of a render in words, or null when there is none to tell. */
export function keyName(mode: Features["mode"]): string | null {
  if (mode.tonic === null) return null;
  const tonic = readNote(mode.tonic);
  if (mode.mode === null) return say(`centered on ${tonic}`, `centrato su ${tonic}`);
  return `${tonic} ${mode.mode === "major" ? say("major", "maggiore") : say("minor", "minore")}`;
}

function brightness(hz: number): string {
  if (hz < 500) return say("dark", "scuro");
  if (hz < 1500) return say("medium", "medio");
  if (hz < 3000) return say("bright", "brillante");
  return say("very bright", "molto brillante");
}

function roughness(value: number): string {
  if (value < 0.08) return say("smooth", "liscio");
  if (value < 0.2) return say("a little rough", "un po' ruvido");
  if (value < 0.35) return say("rough", "ruvido");
  return say("very rough", "molto ruvido");
}

function attack(ms: number): string {
  if (ms < 10) return say("sharp", "secco");
  if (ms < 60) return say("firm", "deciso");
  if (ms < 200) return say("soft", "morbido");
  return say("slow", "lento");
}

// Below this margin over the other mode, the key is a guess worth flagging.
const UNSURE_KEY = 0.2;

const TEMPO_SOURCE = {
  moment: { en: "declared", it: "dichiarato" },
  notes: { en: "from the notes", it: "dalle note" },
  audio: { en: "from the audio", it: "dall'audio" },
} as const satisfies Record<string, Text>;

/** Every measure of a render, in order, for the moment's page. */
export function describeFeatures(f: Features): Measure[] {
  if (f.level.silent) {
    return [
      {
        label: "Volume",
        value: say("silence", "silenzio"),
        detail: say("nothing above -60 dBFS", "niente sopra -60 dBFS"),
      },
    ];
  }
  const clipped = f.level.clipped_ratio > 0.001;
  const mean = one(f.level.rms_dbfs);
  const peak = one(f.level.peak_dbfs);
  const share = one(f.level.clipped_ratio * 100);
  const measures: Measure[] = [
    {
      label: "Volume",
      value: clipped ? say("clipping", "satura") : `${int(f.level.rms_dbfs)} dBFS`,
      detail: clipped
        ? say(
            `mean ${mean} dBFS, peak ${peak} dBFS, ${share}% of the samples at the top`,
            `medio ${mean} dBFS, picco ${peak} dBFS, ${share}% dei campioni al massimo`,
          )
        : say(`mean ${mean} dBFS, peak ${peak} dBFS`, `medio ${mean} dBFS, picco ${peak} dBFS`),
    },
  ];
  const { centroid_hz } = f.brightness;
  if (centroid_hz !== null) {
    measures.push({
      label: say("Brightness", "Brillantezza"),
      value: brightness(centroid_hz),
      detail: say(
        `spectral centroid ${int(centroid_hz)} Hz`,
        `baricentro dello spettro ${int(centroid_hz)} Hz`,
      ),
    });
  }
  if (f.roughness.value !== null) {
    measures.push({
      label: say("Roughness", "Ruvidità"),
      value: roughness(f.roughness.value),
      detail: say(
        `${number(2)(f.roughness.value)} (0 smooth, 0.5 a low sawtooth)`,
        `${number(2)(f.roughness.value)} (0 liscio, 0,5 un dente di sega grave)`,
      ),
    });
  }
  if (f.attack.attack_ms !== null) {
    measures.push({
      label: say("Attack", "Attacco"),
      value: attack(f.attack.attack_ms),
      detail: say(
        `${int(f.attack.attack_ms)} ms, over ${f.attack.onsets} onsets`,
        `${int(f.attack.attack_ms)} ms, su ${f.attack.onsets} attacchi`,
      ),
    });
  }
  measures.push({
    label: say("Pitch", "Altezza"),
    value: f.register.pitch_name
      ? readNote(f.register.pitch_name)
      : say("no single one", "nessuna sola"),
    detail:
      f.register.pitch_hz !== null
        ? `${one(f.register.pitch_hz)} Hz`
        : say(
            "a chord, a noise or a sound without a pitch",
            "un accordo, un rumore o un suono senza altezza",
          ),
  });
  const { clarity } = f.mode;
  measures.push({
    label: say("Key", "Tonalità"),
    value: keyName(f.mode) ?? say("not defined", "non definita"),
    // Few notes fit more than one key: a low margin over the other mode says so.
    detail:
      f.mode.mode !== null && clarity !== null
        ? say(
            `clarity ${number(2)(clarity)}${clarity < UNSURE_KEY ? ", unsure" : ""}`,
            `chiarezza ${number(2)(clarity)}${clarity < UNSURE_KEY ? ", incerta" : ""}`,
          )
        : null,
  });
  if (f.tempo.bpm !== null && f.tempo.source !== null) {
    measures.push({
      label: "Tempo",
      value: `${int(f.tempo.bpm)} BPM`,
      detail: read(TEMPO_SOURCE[f.tempo.source]),
    });
  }
  return measures;
}

/** The two or three words that sum a render up in the library list. */
export function featureTags(f: Features): string[] {
  if (f.level.silent) return [say("silence", "silenzio")];
  const tags: string[] = [];
  if (f.brightness.centroid_hz !== null) tags.push(brightness(f.brightness.centroid_hz));
  if (f.roughness.value !== null) tags.push(roughness(f.roughness.value));
  const key = keyName(f.mode);
  if (key && f.mode.mode !== null) tags.push(key);
  return tags;
}
