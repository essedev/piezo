import { describe, expect, it } from "vitest";
import { searchVoices } from "./voice-search";
import type { LibraryVoice } from "./voices-api";

function voice(name: string, factory: LibraryVoice["factory"] = null): LibraryVoice {
  return {
    id: name,
    name,
    patch: { schema_version: 4, modules: [], cables: [], layout: { modules: {} } },
    inputs: [],
    outputs: [],
    knobs: [],
    taste: { judged: 0, liked: 0, valence: null, arousal: null, words: ["cupo"] },
    factory,
  };
}

const acid = voice("Acid bass", {
  role: "bass",
  description: { en: "Squelchy bass.", it: "Basso risonante." },
  polyphony: 1,
  low: 30,
  high: 60,
  tags: ["303", "techno"],
});
const mine = voice("Tappeto mio");

describe("searchVoices", () => {
  it("keeps every voice, in order, without a query", () => {
    expect(searchVoices([acid, mine], "  ")).toEqual([acid, mine]);
  });

  it("finds a factory voice by name, tag or description in either language", () => {
    for (const query of ["ACID", "techno 303", "risonante", "squelchy"])
      expect(searchVoices([acid, mine], query)).toEqual([acid]);
  });

  it("finds the user's own by name and by the words of its judgments", () => {
    expect(searchVoices([acid, mine], "tappeto cupo")).toEqual([mine]);
    expect(searchVoices([acid, mine], "tappeto acid")).toEqual([]);
  });
});
