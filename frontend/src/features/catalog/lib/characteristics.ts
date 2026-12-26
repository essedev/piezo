// The characteristics every module declares in the engine (family, behavior, the signal of each
// port), with the words the UI uses for them. Families are listed in the order the palette
// shows them.
import type { Catalog, ModuleSpec, SignalKind } from "@engine/piezo_engine";
import type { PatchSound } from "@engine/patch";

export type Family = ModuleSpec["family"];
export type Behavior = ModuleSpec["behavior"];

/** Families, in palette order, with what each one does in the sound. */
export const FAMILIES: { id: Family; label: string; description: string }[] = [
  { id: "time", label: "Tempo", description: "scandisce il tempo e fa avanzare la musica" },
  { id: "chance", label: "Caso", description: "porta valori imprevisti, ma ripetibili" },
  {
    id: "modulation",
    label: "Modulazione",
    description: "muove, dosa e sposta i segnali di controllo",
  },
  { id: "sound", label: "Suono", description: "genera la vibrazione da cui nasce il suono" },
  { id: "timbre", label: "Timbro", description: "cambia il colore del suono" },
  { id: "dynamics", label: "Dinamica", description: "decide quanto e quando il suono si sente" },
  { id: "space", label: "Spazio", description: "dà al suono un luogo: echi e riverberi" },
  { id: "io", label: "Ingressi e uscite", description: "collega la patch a te e alle casse" },
];

/** Behaviors, with what each one means. */
export const BEHAVIORS: Record<Behavior, { label: string; description: string }> = {
  active: { label: "attivo", description: "produce qualcosa da solo, senza ricevere nulla" },
  passive: { label: "passivo", description: "agisce solo su quello che riceve" },
  live: { label: "dal vivo", description: "lo muovi tu, suonando" },
};

/** Signal kinds, in legend order, with their name in the page: cables and jacks take their color. */
export const SIGNALS: { id: SignalKind; label: string }[] = [
  { id: "audio", label: "audio" },
  { id: "control", label: "controllo" },
  { id: "gate", label: "gate" },
];

/** The family entry of a module, with a fallback for an unknown id. */
export function familyOf(spec: ModuleSpec) {
  return (
    FAMILIES.find((f) => f.id === spec.family) ?? {
      id: spec.family,
      label: spec.family,
      description: "",
    }
  );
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
