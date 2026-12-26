// The characteristics every module declares in the engine (family, behavior, the signal of each
// port), with the words the UI uses for them. Families are listed in the order the palette
// shows them.
import { read, type Text } from "@engine/locale";
import type { Catalog, ModuleSpec, SignalKind } from "@engine/piezo_engine";
import type { PatchSound } from "@engine/patch";

export type Family = ModuleSpec["family"];
export type Behavior = ModuleSpec["behavior"];

/** Families, in palette order, with what each one does in the sound. */
export const FAMILIES: { id: Family; label: Text; description: Text }[] = [
  {
    id: "time",
    label: { en: "Time", it: "Tempo" },
    description: {
      en: "keeps time and moves the music along",
      it: "scandisce il tempo e fa avanzare la musica",
    },
  },
  {
    id: "chance",
    label: { en: "Chance", it: "Caso" },
    description: {
      en: "brings values you don't expect, but can repeat",
      it: "porta valori imprevisti, ma ripetibili",
    },
  },
  {
    id: "modulation",
    label: { en: "Modulation", it: "Modulazione" },
    description: {
      en: "moves, scales and shifts control signals",
      it: "muove, dosa e sposta i segnali di controllo",
    },
  },
  {
    id: "sound",
    label: { en: "Sound", it: "Suono" },
    description: {
      en: "makes the vibration the sound comes from",
      it: "genera la vibrazione da cui nasce il suono",
    },
  },
  {
    id: "timbre",
    label: { en: "Timbre", it: "Timbro" },
    description: { en: "changes the color of the sound", it: "cambia il colore del suono" },
  },
  {
    id: "dynamics",
    label: { en: "Dynamics", it: "Dinamica" },
    description: {
      en: "decides how much and when the sound is heard",
      it: "decide quanto e quando il suono si sente",
    },
  },
  {
    id: "space",
    label: { en: "Space", it: "Spazio" },
    description: {
      en: "gives the sound a place: echoes and reverbs",
      it: "dà al suono un luogo: echi e riverberi",
    },
  },
  {
    id: "io",
    label: { en: "Inputs and outputs", it: "Ingressi e uscite" },
    description: {
      en: "connects the patch to you and to the speakers",
      it: "collega la patch a te e alle casse",
    },
  },
];

/** Behaviors, with what each one means. */
export const BEHAVIORS: Record<Behavior, { label: Text; description: Text }> = {
  active: {
    label: { en: "active", it: "attivo" },
    description: {
      en: "makes something on its own, without receiving anything",
      it: "produce qualcosa da solo, senza ricevere nulla",
    },
  },
  passive: {
    label: { en: "passive", it: "passivo" },
    description: { en: "acts only on what it receives", it: "agisce solo su quello che riceve" },
  },
  live: {
    label: { en: "live", it: "dal vivo" },
    description: { en: "you move it, by playing", it: "lo muovi tu, suonando" },
  },
};

/** Signal kinds, in legend order, with their name: cables and jacks take their color. */
export const SIGNALS: { id: SignalKind; label: Text }[] = [
  { id: "audio", label: { en: "audio", it: "audio" } },
  { id: "control", label: { en: "control", it: "controllo" } },
  { id: "gate", label: { en: "gate", it: "gate" } },
];

/** The family entry of a module, with a fallback for an unknown id. */
export function familyOf(spec: ModuleSpec): { label: string; description: string } {
  const family = FAMILIES.find((f) => f.id === spec.family);
  if (!family) return { label: spec.family, description: "" };
  return { label: read(family.label), description: read(family.description) };
}

/** Whether a patch moves on its own: it holds an active module of the time family. */
export function movesOnItsOwn(
  patch: { modules: readonly Pick<PatchSound["modules"][number], "type">[] },
  catalog: Catalog,
): boolean {
  return patch.modules.some((m) => {
    const spec = catalog.modules.find((s) => s.type === m.type);
    return spec?.family === "time" && spec.behavior === "active";
  });
}
