// The judgment plane and the word chips: where a point falls in valence and arousal, what to
// call that corner, and how typed words become chips. Pure, for the components and the tests.
import { say } from "@engine/locale";

/** A point on the plane: valence (x) and arousal (y), each from -1 to 1. */
export interface Point {
  valence: number;
  arousal: number;
}

const clamp = (value: number) => Math.min(1, Math.max(-1, value));
const step = (value: number) => Math.round(clamp(value) * 100) / 100;

/**
 * The point under the pointer, from its position inside the plane's box: left is unpleasant,
 * right pleasant, top agitated, bottom calm; rounded to hundredths.
 */
export function pointAt(x: number, y: number, width: number, height: number): Point {
  return {
    valence: step((x / width) * 2 - 1),
    arousal: step(1 - (y / height) * 2),
  };
}

/** The point moved by the arrow keys: a tenth per press, a hundredth with Shift. */
export function nudged(point: Point, key: string, fine: boolean): Point | null {
  const delta = fine ? 0.01 : 0.1;
  const moves: Record<string, [number, number]> = {
    ArrowLeft: [-delta, 0],
    ArrowRight: [delta, 0],
    ArrowUp: [0, delta],
    ArrowDown: [0, -delta],
  };
  const move = moves[key];
  if (!move) return null;
  return { valence: step(point.valence + move[0]), arousal: step(point.arousal + move[1]) };
}

const feel = (valence: number) =>
  Math.abs(valence) < 0.2
    ? say("neutral", "neutro")
    : valence > 0
      ? say("pleasant", "piacevole")
      : say("unpleasant", "spiacevole");
const energy = (arousal: number) =>
  Math.abs(arousal) < 0.2
    ? say("neither calm nor agitated", "né calmo né agitato")
    : arousal > 0
      ? say("agitated", "agitato")
      : say("calm", "calmo");

/** The corner a point is in, in words: "pleasant, agitated", "unpleasant, calm". */
export function describePoint({ valence, arousal }: Point): string {
  return `${feel(valence)}, ${energy(arousal)}`;
}

/** A judgment in one line for lists: the corner (or its half given), then the words. */
export function judgmentSummary(judgment: {
  valence: number | null;
  arousal: number | null;
  words: string[];
  note: string | null;
}): string {
  const { valence, arousal } = judgment;
  const corner = [
    valence === null ? null : feel(valence),
    arousal === null ? null : energy(arousal),
  ]
    .filter(Boolean)
    .join(", ");
  const parts = [corner, judgment.words.join(", ")].filter(Boolean);
  return parts.join(" · ") || judgment.note || "";
}

export const MAX_WORDS = 12;
export const MAX_WORD_LENGTH = 40;

/**
 * The chips after the user typed: words separated by commas or Enter are added, lowercase,
 * without repeats, at most MAX_WORDS; returns the chips and what stays in the field.
 */
export function addWords(chips: string[], typed: string, commit: boolean): [string[], string] {
  const parts = typed.split(",");
  const rest = commit ? "" : (parts.pop() ?? "");
  const next = [...chips];
  for (const part of parts) {
    const word = part
      .split(/\s+/)
      .filter(Boolean)
      .join(" ")
      .toLowerCase()
      .slice(0, MAX_WORD_LENGTH);
    if (word && !next.includes(word) && next.length < MAX_WORDS) next.push(word);
  }
  return [next, rest];
}
