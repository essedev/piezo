// Scenes in the page (docs/features/scenes.md #Pagina): what a new scene keeps, which scene the
// knobs are on now, and free ids.
import type { Catalog } from "@engine/piezo_engine";
import { SUB_PREFIX, moduleSpec, patchCatalog, sceneKey, type Patch } from "@engine/patch";

/** The glide times the bar offers, in seconds. */
export const MORPHS = [0, 1, 2, 4, 8] as const;

/**
 * The values a new scene keeps: every exposed knob of the sub-patches, and every other knob of
 * the patch away from its default. Choices of the keyboard (its voices) stay out: they are how
 * it is played, not a mood.
 */
export function sceneValues(patch: Patch, catalog: Catalog): Record<string, number> {
  const scope = patchCatalog(catalog, patch);
  const values: Record<string, number> = {};
  for (const m of patch.modules) {
    if (m.type === "keyboard") continue;
    const spec = moduleSpec(scope, m.type);
    for (const p of spec?.params ?? []) {
      const value = m.params[p.id];
      if (value === undefined) continue;
      if (m.type.startsWith(SUB_PREFIX) || value !== p.default) values[`${m.id}.${p.id}`] = value;
    }
  }
  return values;
}

/** The scene the knobs are on right now: every one of its values as the patch has it. */
export function currentScene(patch: Patch): string | null {
  for (const [id, scene] of Object.entries(patch.scenes ?? {})) {
    const entries = Object.entries(scene.values);
    if (entries.length === 0) continue;
    const on = entries.every(([key, value]) => {
      const ref = sceneKey(key);
      return ref && patch.modules.find((m) => m.id === ref.module)?.params[ref.param] === value;
    });
    if (on) return id;
  }
  return null;
}

/** A scene id from a name, free in the patch. */
export function freeSceneId(patch: Patch, name: string): string {
  const base =
    name
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, "-")
      .replace(/^-+|-+$/g, "")
      .replace(/^[^a-z]+/, "") || "scena";
  if (!patch.scenes?.[base]) return base;
  for (let n = 2; ; n++) if (!patch.scenes[`${base}-${n}`]) return `${base}-${n}`;
}

/** The clocks a recall can wait for: the patch's, and those inside its sub-patches. */
export function clocks(patch: Patch): { id: string; label: string }[] {
  const found: { id: string; label: string }[] = [];
  for (const m of patch.modules) {
    if (m.type === "clock") found.push({ id: m.id, label: m.label ?? m.id });
    if (!m.type.startsWith(SUB_PREFIX)) continue;
    const inside = patch.definitions?.[m.type.slice(SUB_PREFIX.length)]?.patch;
    for (const inner of inside?.modules ?? []) {
      if (inner.type === "clock")
        found.push({ id: `${m.id}/${inner.id}`, label: `${m.id} · ${inner.id}` });
    }
  }
  return found;
}
