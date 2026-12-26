// The language of what a person reads, for the bindings and the page (docs/CONVENTIONS.md).
// Texts sit next to each other in both languages where they are used, through `say`; the page
// chooses the language, everything else (Node, the AudioWorklet) stays in English.

/** A language the page speaks. */
export type Locale = "en" | "it";

/** A text in both languages, for a constant read later than the moment it is written. */
export interface Text {
  en: string;
  it: string;
}

let current: Locale = "en";

/** The language texts are said in. */
export function getLocale(): Locale {
  return current;
}

/** Changes the language of every text said from now on. */
export function setLocale(locale: Locale): void {
  current = locale;
}

/** The text in the current language. */
export function say(en: string, it: string): string {
  return current === "it" ? it : en;
}

/** A text kept in both languages, read in the current one. */
export function read(text: Text): string {
  return text[current];
}
