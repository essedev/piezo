// The language of the page: English or Italian, from what the person chose before, else from the
// browser. The texts themselves are said by engine/bindings/js/locale.ts; here is who decides,
// who hears of a change, and how numbers and dates are written.
import { useSyncExternalStore } from "react";
import { getLocale, setLocale, type Locale } from "@engine/locale";

const KEY = "piezo.language";
// A choice made on the login screen, waiting for an account to be kept with.
const CHOICE_KEY = "piezo.language.chosen";
// Tells the backend the language of its messages (backend/app/core/locale.py).
const HEADER = "X-Piezo-Language";
const listeners = new Set<() => void>();

/** The languages of the page, each by its own name. */
export const LANGUAGES: readonly { id: Locale; name: string }[] = [
  { id: "en", name: "English" },
  { id: "it", name: "Italiano" },
];

/** Whether a value read from storage or from the server is a language of the page. */
export function isLocale(value: unknown): value is Locale {
  return value === "en" || value === "it";
}

/** The language for these browser preferences: Italian when it comes before English. */
export function preferredLocale(languages: readonly string[]): Locale {
  for (const tag of languages) {
    const language = tag.toLowerCase().split("-")[0];
    if (isLocale(language)) return language;
  }
  return "en";
}

// A language kept in this browser under a key.
function readKey(key: string): Locale | null {
  try {
    const stored = localStorage.getItem(key);
    return isLocale(stored) ? stored : null;
  } catch {
    // Storage blocked: the browser's preferences decide.
    return null;
  }
}

/** Switches the page to a language, at once and without a reload. */
export function showLocale(locale: Locale): void {
  setLocale(locale);
  document.documentElement.lang = locale;
  for (const listener of listeners) listener();
}

function keep(key: string, value: string | null): void {
  try {
    if (value === null) localStorage.removeItem(key);
    else localStorage.setItem(key, value);
  } catch {
    // Storage blocked: the choice lasts as long as the page.
  }
}

/** Switches the page and remembers the language in this browser, for the page before login. */
export function rememberLocale(locale: Locale): void {
  keep(KEY, locale);
  if (locale !== getLocale()) showLocale(locale);
}

/** The person chose a language while logged in: the caller saves it with the account. */
export function chooseLocale(locale: Locale): void {
  keep(CHOICE_KEY, null);
  rememberLocale(locale);
}

/** The person chose a language before the login: the account learns it once they are in. */
export function chooseLocaleForAccount(locale: Locale): void {
  keep(CHOICE_KEY, locale);
  rememberLocale(locale);
}

/** The choice made before the login, if any; it is given once. */
export function takeLocaleChoice(): Locale | null {
  const chosen = readKey(CHOICE_KEY);
  keep(CHOICE_KEY, null);
  return chosen;
}

/** Sets the language before the first render. */
export function startLocale(): void {
  showLocale(readKey(KEY) ?? preferredLocale(navigator.languages));
}

/** The headers that ask the backend for messages in the language of the page. */
export function languageHeaders(): Record<string, string> {
  return { [HEADER]: getLocale() };
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** The current language; a component that reads it renders again when it changes. The page
 * renders from the top, so only memoised components and values have to ask. */
export function useLocale(): Locale {
  return useSyncExternalStore(subscribe, getLocale, getLocale);
}

// English dates follow the reader's own English (26 Dec or Dec 26), when the browser names one.
function intlTag(): string {
  if (getLocale() === "it") return "it-IT";
  return navigator.languages.find((tag) => /^en\b/i.test(tag)) ?? "en";
}

const formats = new Map<string, Intl.NumberFormat | Intl.DateTimeFormat>();

function cached<T extends Intl.NumberFormat | Intl.DateTimeFormat>(
  kind: string,
  options: object,
  make: (tag: string) => T,
): T {
  const tag = intlTag();
  const key = `${kind} ${tag} ${JSON.stringify(options)}`;
  const known = formats.get(key) as T | undefined;
  if (known) return known;
  const made = make(tag);
  formats.set(key, made);
  return made;
}

/** A number in the current language. */
export function formatNumber(value: number, options: Intl.NumberFormatOptions = {}): string {
  return cached("number", options, (tag) => new Intl.NumberFormat(tag, options)).format(value);
}

/** A date or a time in the current language. */
export function formatDate(date: Date | number, options: Intl.DateTimeFormatOptions): string {
  // On a 12 hour clock nobody writes the leading zero: 9:05 AM, where Italian has 09:05.
  if (getLocale() === "en" && options.hour) options = { ...options, hour: "numeric" };
  return cached("date", options, (tag) => new Intl.DateTimeFormat(tag, options)).format(date);
}
