import { describe, expect, it } from "vitest";
import type { Features } from "./api";
import { readNote } from "../../../lib/notes";
import { describeFeatures, featureTags, keyName } from "./describe";

const features: Features = {
  version: 1,
  level: {
    rms_dbfs: -18.24,
    peak_dbfs: -6.02,
    loudest_dbfs: -12,
    clipped_ratio: 0,
    sounding_ratio: 0.8,
    silent: false,
  },
  brightness: { centroid_hz: 820.4, rolloff_hz: 1500 },
  roughness: { value: 0.31, flatness: 0.01 },
  attack: { attack_ms: 4.2, onsets: 4 },
  register: {
    pitch_hz: 220.1,
    pitch_midi: 57,
    pitch_name: "A3",
    low_midi: 57,
    high_midi: 57,
    voiced_ratio: 1,
  },
  mode: { tonic: "A", mode: "minor", correlation: 0.9, clarity: 0.2 },
  tempo: { bpm: 120.4, source: "notes", onset_rate_hz: 2 },
};

describe("describeFeatures", () => {
  it("names each quality and keeps the number behind it", () => {
    expect(describeFeatures(features)).toEqual([
      { label: "Volume", value: "-18 dBFS", detail: "medio -18,2 dBFS, picco -6 dBFS" },
      { label: "Brillantezza", value: "medio", detail: "baricentro dello spettro 820 Hz" },
      { label: "Ruvidità", value: "ruvido", detail: "0,31 (0 liscio, 0,5 un dente di sega grave)" },
      { label: "Attacco", value: "secco", detail: "4 ms, su 4 attacchi" },
      { label: "Altezza", value: "La3", detail: "220,1 Hz" },
      { label: "Tonalità", value: "La minore", detail: "chiarezza 0,2" },
      { label: "Tempo", value: "120 BPM", detail: "dalle note" },
    ]);
  });

  it("says when the render is silent, clips or has no pitch", () => {
    const silent = { ...features, level: { ...features.level, silent: true } };
    expect(describeFeatures(silent)).toEqual([
      { label: "Volume", value: "silenzio", detail: "niente sopra -60 dBFS" },
    ]);
    const loud = { ...features, level: { ...features.level, clipped_ratio: 0.012 } };
    expect(describeFeatures(loud)[0].value).toBe("satura");
    expect(describeFeatures(loud)[0].detail).toContain("1,2% dei campioni al massimo");
    const chord = {
      ...features,
      register: { ...features.register, pitch_hz: null, pitch_name: null },
      mode: { tonic: "C", mode: null, correlation: 0.7, clarity: 0.01 },
      tempo: { bpm: null, source: null, onset_rate_hz: 0 },
    } satisfies Features;
    const measures = describeFeatures(chord);
    expect(measures.find((m) => m.label === "Altezza")?.value).toBe("nessuna sola");
    expect(measures.find((m) => m.label === "Tonalità")).toEqual({
      label: "Tonalità",
      value: "centrato su Do",
      detail: null,
    });
    const unsure = { ...features, mode: { ...features.mode, clarity: 0.15 } };
    expect(describeFeatures(unsure).find((m) => m.label === "Tonalità")?.detail).toBe(
      "chiarezza 0,15, incerta",
    );
    expect(measures.some((m) => m.label === "Tempo")).toBe(false);
  });
});

describe("featureTags", () => {
  it("sums a render up in a few words, the key only when its mode is clear", () => {
    expect(featureTags(features)).toEqual(["medio", "ruvido", "La minore"]);
    const open = { ...features, mode: { ...features.mode, mode: null } };
    expect(featureTags(open)).toEqual(["medio", "ruvido"]);
  });
});

describe("note names", () => {
  it("are Italian, middle C being Do4", () => {
    expect(readNote("C4")).toBe("Do4");
    expect(readNote("F#2")).toBe("Fa#2");
    expect(readNote("B")).toBe("Si");
    expect(keyName({ tonic: "G", mode: "major", correlation: 0.8, clarity: 0.1 })).toBe(
      "Sol maggiore",
    );
    expect(keyName({ tonic: null, mode: null, correlation: null, clarity: null })).toBeNull();
  });
});
