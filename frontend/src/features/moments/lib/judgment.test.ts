import { describe, expect, it } from "vitest";
import { MAX_WORDS, addWords, describePoint, judgmentSummary, nudged, pointAt } from "./judgment";

describe("the judgment plane", () => {
  it("reads valence left to right and arousal bottom to top", () => {
    expect(pointAt(0, 0, 200, 100)).toEqual({ valence: -1, arousal: 1 });
    expect(pointAt(200, 100, 200, 100)).toEqual({ valence: 1, arousal: -1 });
    expect(pointAt(150, 25, 200, 100)).toEqual({ valence: 0.5, arousal: 0.5 });
    expect(pointAt(-20, 140, 200, 100)).toEqual({ valence: -1, arousal: -1 });
  });

  it("moves with the arrows, finer with Shift, within the bounds", () => {
    expect(nudged({ valence: 0, arousal: 0 }, "ArrowRight", false)).toEqual({
      valence: 0.1,
      arousal: 0,
    });
    expect(nudged({ valence: 0.5, arousal: 0.2 }, "ArrowDown", true)).toEqual({
      valence: 0.5,
      arousal: 0.19,
    });
    expect(nudged({ valence: 1, arousal: 1 }, "ArrowUp", false)).toEqual({
      valence: 1,
      arousal: 1,
    });
    expect(nudged({ valence: 0, arousal: 0 }, "Enter", false)).toBeNull();
  });

  it("names the corner of a point", () => {
    expect(describePoint({ valence: 0.7, arousal: 0.6 })).toBe("piacevole, agitato");
    expect(describePoint({ valence: -0.5, arousal: -0.8 })).toBe("spiacevole, calmo");
    expect(describePoint({ valence: 0.1, arousal: 0 })).toBe("neutro, né calmo né agitato");
  });
});

describe("judgmentSummary", () => {
  it("tells what was given: the corner, half of it, the words, else the note", () => {
    const base = { valence: null, arousal: null, words: [], note: null };
    expect(judgmentSummary({ ...base, valence: -0.6, arousal: -0.4, words: ["notte"] })).toBe(
      "spiacevole, calmo · notte",
    );
    expect(judgmentSummary({ ...base, arousal: 0.9 })).toBe("agitato");
    expect(judgmentSummary({ ...base, note: "mi ricorda il mare" })).toBe("mi ricorda il mare");
    expect(judgmentSummary(base)).toBe("");
  });
});

describe("word chips", () => {
  it("adds words at commas and on Enter, lowercase and without repeats", () => {
    expect(addWords([], "Notte, malinconico", false)).toEqual([["notte"], " malinconico"]);
    expect(addWords(["notte"], "  Malinconico  Lento ", true)).toEqual([
      ["notte", "malinconico lento"],
      "",
    ]);
    expect(addWords(["notte"], "NOTTE,", false)).toEqual([["notte"], ""]);
    expect(addWords([], " , ,", true)).toEqual([[], ""]);
  });

  it("stops at the most words a judgment takes", () => {
    const full = Array.from({ length: MAX_WORDS }, (_, i) => `parola ${i}`);
    expect(addWords(full, "un'altra", true)[0]).toHaveLength(MAX_WORDS);
  });
});
