// Cables into parameters (patch v3): the depth a new one starts with, how it changes under a
// drag, and how far the cables move each parameter, for the ring on its knob.
import type { Catalog } from "@engine/piezo_engine";
import { MAX_AMOUNT, cableTarget, type Patch, type PortRef } from "@engine/patch";

/** The depth of a new cable into a parameter: a quarter of the knob's travel. */
export const NEW_AMOUNT = 0.25;

/** Vertical pixels for a whole unit of depth, as a drag on the cable's depth label. */
export const AMOUNT_DRAG_PX = 200;

/** Whether a cable would land on a parameter of the module rather than on an input. */
export function isParamEnd(patch: Patch, catalog: Catalog, to: PortRef): boolean {
  return cableTarget(patch, catalog, { from: to, to }) === "param";
}

/** A depth kept within its range, on hundredths: what a drag or an arrow key sets. */
export function clampAmount(amount: number): number {
  const clamped = Math.min(MAX_AMOUNT, Math.max(-MAX_AMOUNT, amount));
  return Math.round(clamped * 100) / 100;
}

/** The depth as the label on the cable shows it, with its sign: "+0.25", "-1". */
export function formatAmount(amount: number): string {
  const text = String(Math.round(amount * 100) / 100);
  return amount > 0 ? `+${text}` : text;
}

/** The summed depth of the cables into each parameter, by module id. */
export function modulation(patch: Patch): Map<string, Record<string, number>> {
  const byModule = new Map<string, Record<string, number>>();
  for (const cable of patch.cables) {
    if (cable.amount === undefined) continue;
    const params = byModule.get(cable.to.module) ?? {};
    params[cable.to.port] = (params[cable.to.port] ?? 0) + cable.amount;
    byModule.set(cable.to.module, params);
  }
  return byModule;
}
