// The Studio pages in both languages: a page id means the same page in docs/it and docs/en, with
// the names of its language (the catalog in Italian, labels.en.json in English), and no link
// leads nowhere. Also that labels.en.json names exactly what the catalog declares.
import { readdirSync, readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { test } from "node:test";
import { fileURLToPath } from "node:url";
import { PiezoEngine } from "../../bindings/js/piezo_engine.ts";

const ENGINE_DIR = fileURLToPath(new URL("../../", import.meta.url));
const wasm = new WebAssembly.Module(readFileSync(`${ENGINE_DIR}build/engine.wasm`));
const catalog = PiezoEngine.fromModule(wasm, 48000).catalog;

interface EnglishParam {
  label: string;
  unit?: string;
  options?: string[];
}
interface EnglishModule {
  label: string;
  kind: string;
  inputs: Record<string, string>;
  outputs: Record<string, string>;
  params: Record<string, EnglishParam>;
}
const english: Record<string, EnglishModule> = JSON.parse(
  readFileSync(`${ENGINE_DIR}modules/labels.en.json`, "utf8"),
);

const LANGUAGES = ["it", "en"] as const;
type Language = (typeof LANGUAGES)[number];

const folder = (language: Language) => `${ENGINE_DIR}modules/docs/${language}`;
const pagesIn = (path: string) =>
  readdirSync(path)
    .filter((name) => name.endsWith(".md"))
    .map((name) => name.slice(0, -".md".length))
    .sort();
const guideOrder = (language: Language): string[] =>
  JSON.parse(readFileSync(`${folder(language)}/guide/order.json`, "utf8"));

const types = catalog.modules.map((spec) => spec.type).sort();
const guide = guideOrder("it");

function source(language: Language, id: string): string {
  const path = guide.includes(id) ? `guide/${id}` : id;
  return readFileSync(`${folder(language)}/${path}.md`, "utf8");
}

const links = (text: string) => [...text.matchAll(/\]\(([^)\s]+)\)/g)].map((match) => match[1]);
const count = (text: string, pattern: RegExp) => (text.match(pattern) ?? []).length;
// "Note 1" … "Note 8" are explained once, by their common stem.
const stem = (label: string) => label.replace(/\s+\d+$/, "");

test("labels.en.json names exactly what the catalog declares", () => {
  assert.deepEqual(Object.keys(english).sort(), types);
  for (const spec of catalog.modules) {
    const names = english[spec.type];
    const ids = (items: { id: string }[]) => items.map((item) => item.id).sort();
    assert.deepEqual(Object.keys(names.inputs).sort(), ids(spec.inputs), `${spec.type} inputs`);
    assert.deepEqual(Object.keys(names.outputs).sort(), ids(spec.outputs), `${spec.type} outputs`);
    assert.deepEqual(Object.keys(names.params).sort(), ids(spec.params), `${spec.type} params`);
    for (const param of spec.params) {
      assert.equal(
        names.params[param.id].options?.length ?? 0,
        param.options?.length ?? 0,
        `${spec.type}.${param.id} options`,
      );
    }
  }
});

for (const language of LANGUAGES) {
  test(`docs/${language} has a page for every module and every guide id, and no other`, () => {
    assert.deepEqual(pagesIn(folder(language)), types);
    assert.deepEqual(guideOrder(language), guide);
    assert.deepEqual(pagesIn(`${folder(language)}/guide`), [...guide].sort());
  });

  test(`every module page in docs/${language} names its module, controls and jacks`, () => {
    for (const spec of catalog.modules) {
      const names = english[spec.type];
      const inEnglish = language === "en";
      const label = inEnglish ? names.label : spec.label;
      const kind = inEnglish ? names.kind : spec.kind;
      const text = source(language, spec.type);
      assert.deepEqual(text.split("\n").slice(0, 3), [`# ${label}`, kind, ""], spec.type);
      const labels = inEnglish
        ? [
            ...Object.values(names.inputs),
            ...Object.values(names.outputs),
            ...Object.values(names.params).map((param) => param.label),
          ]
        : [...spec.inputs, ...spec.outputs, ...spec.params].map((item) => item.label);
      for (const item of labels) {
        assert.ok(text.includes(`**${stem(item)}`), `${language}/${spec.type}: "${item}"`);
      }
    }
  });

  test(`every link in docs/${language} opens a page`, () => {
    const known = new Set([...types, ...guide]);
    for (const id of known) {
      for (const target of links(source(language, id))) {
        assert.ok(known.has(target), `${language}/${id} links to "${target}"`);
      }
    }
  });
}

test("a page is the same page in both languages: same links, sections and points", () => {
  for (const id of [...types, ...guide]) {
    const [it, en] = LANGUAGES.map((language) => source(language, id));
    assert.deepEqual(links(en).sort(), links(it).sort(), `${id} links`);
    assert.equal(count(en, /^## /gm), count(it, /^## /gm), `${id} sections`);
    assert.equal(count(en, /^- /gm), count(it, /^- /gm), `${id} points`);
  }
});

test("no page has an em dash or a section sign", () => {
  for (const language of LANGUAGES) {
    for (const id of [...types, ...guide]) {
      assert.doesNotMatch(source(language, id), /[—§]/, `${language}/${id}`);
    }
  }
});
