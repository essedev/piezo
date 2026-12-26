import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getLocale, read, say, setLocale } from "@engine/locale";
import {
  chooseLocale,
  chooseLocaleForAccount,
  formatDate,
  formatNumber,
  languageHeaders,
  preferredLocale,
  startLocale,
  takeLocaleChoice,
} from "./locale";

const html = { lang: "" };

function browser(languages: string[]) {
  const kept = new Map<string, string>();
  html.lang = "";
  vi.stubGlobal("document", { documentElement: html });
  vi.stubGlobal("navigator", { languages });
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => kept.get(key) ?? null,
    setItem: (key: string, value: string) => void kept.set(key, value),
    removeItem: (key: string) => void kept.delete(key),
  });
}

beforeEach(() => browser(["en-GB", "en"]));
afterEach(() => vi.unstubAllGlobals());

it("says a text in the current language", () => {
  const save = { en: "Save", it: "Salva" };
  expect([say("Save", "Salva"), read(save)]).toEqual(["Salva", "Salva"]);
  setLocale("en");
  expect([say("Save", "Salva"), read(save)]).toEqual(["Save", "Save"]);
});

it.each([
  [["it-IT", "it", "en-US"], "it"],
  [["en-US", "it"], "en"],
  [["de-DE", "it", "en"], "it"],
  [["fr-FR"], "en"],
  [[], "en"],
])("a browser that prefers %j reads %s", (languages, locale) => {
  expect(preferredLocale(languages)).toBe(locale);
});

describe("the language of the page", () => {
  it("comes from the browser, and a choice made here wins over it", () => {
    startLocale();
    expect([getLocale(), html.lang]).toEqual(["en", "en"]);
    expect(languageHeaders()).toEqual({ "X-Piezo-Language": "en" });
    chooseLocale("it");
    expect([getLocale(), html.lang]).toEqual(["it", "it"]);
    expect(languageHeaders()).toEqual({ "X-Piezo-Language": "it" });
    setLocale("en");
    startLocale();
    expect(getLocale()).toBe("it");
  });

  it("gives the account a choice made before the login, once", () => {
    expect(takeLocaleChoice()).toBeNull();
    chooseLocaleForAccount("it");
    expect(takeLocaleChoice()).toBe("it");
    expect(takeLocaleChoice()).toBeNull();
    // A choice made while logged in has already gone to the account.
    chooseLocaleForAccount("it");
    chooseLocale("en");
    expect(takeLocaleChoice()).toBeNull();
  });

  it("works with the storage blocked", () => {
    const blocked = () => {
      throw new Error("blocked");
    };
    vi.stubGlobal("localStorage", { getItem: blocked, setItem: blocked, removeItem: blocked });
    startLocale();
    chooseLocale("it");
    expect(getLocale()).toBe("it");
  });
});

it("writes numbers and dates as the language does", () => {
  const day = new Date(2026, 11, 26);
  const long = { day: "numeric", month: "long" } as const;
  expect([formatNumber(1.5), formatDate(day, long)]).toEqual(["1,5", "26 dicembre"]);
  setLocale("en");
  // The order of day and month is the reader's own English.
  expect([formatNumber(1.5), formatDate(day, long)]).toEqual(["1.5", "26 December"]);
  vi.stubGlobal("navigator", { languages: ["en-US"] });
  const time = { hour: "2-digit", minute: "2-digit" } as const;
  expect(formatDate(new Date(2026, 11, 26, 9, 5), time)).toMatch(/^9:05\sAM$/);
  setLocale("it");
  expect(formatDate(new Date(2026, 11, 26, 9, 5), time)).toBe("09:05");
});
