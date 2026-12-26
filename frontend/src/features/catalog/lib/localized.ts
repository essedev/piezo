// The catalog in the language of the page. The engine's own carries the Italian names; the
// English ones are in engine/modules/labels.en.json. Only what a person reads changes: types,
// port and parameter ids, ranges and the ids of new modules stay the engine's.
import labels from "../../../../../engine/modules/labels.en.json";
import type { Locale } from "@engine/locale";
import type { Catalog, ModuleSpec, ParamSpec, PortSpec } from "@engine/piezo_engine";
import { useLocale } from "../../../lib/locale";

interface ParamLabels {
  label: string;
  unit?: string;
  options?: string[];
}

/** The English names of a module: its own, its jacks' and its parameters'. */
export interface ModuleLabels {
  label: string;
  kind: string;
  inputs: Record<string, string>;
  outputs: Record<string, string>;
  params: Record<string, ParamLabels>;
}

/** The English names of every module, by type. */
export const ENGLISH_LABELS: Record<string, ModuleLabels> = labels;

const ports = (specs: PortSpec[], names: Record<string, string>) =>
  specs.map((port) => ({ ...port, label: names[port.id] ?? port.label }));

function param(spec: ParamSpec, names: ParamLabels | undefined): ParamSpec {
  if (!names) return spec;
  return {
    ...spec,
    label: names.label,
    unit: names.unit ?? spec.unit,
    options: names.options ?? spec.options,
  };
}

function inEnglish(spec: ModuleSpec): ModuleSpec {
  const names = ENGLISH_LABELS[spec.type];
  if (!names) return spec;
  return {
    ...spec,
    label: names.label,
    id_label: spec.label,
    kind: names.kind,
    inputs: ports(spec.inputs, names.inputs),
    outputs: ports(spec.outputs, names.outputs),
    params: spec.params.map((p) => param(p, names.params[p.id])),
  };
}

const english = new WeakMap<Catalog, Catalog>();

/** The engine's catalog with its names in a language; the same object for the same catalog. */
export function localizedCatalog(catalog: Catalog, locale: Locale): Catalog {
  if (locale === "it") return catalog;
  let made = english.get(catalog);
  if (!made) {
    made = { modules: catalog.modules.map(inEnglish), locale: "en" };
    english.set(catalog, made);
  }
  return made;
}

/** The engine's catalog as the page shows it now. The live session and the audio engine keep
 * the engine's own: a change of language must not reconnect or restart them. */
export function useLocalizedCatalog(catalog: Catalog): Catalog {
  return localizedCatalog(catalog, useLocale());
}
