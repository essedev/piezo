// A knob gliding from one value to another (docs/features/scenes.md): the steps a scene's recall
// sends the engine, every 10 ms, in a straight line through the knob's travel. Erasable
// TypeScript only. Mirrors backend/app/patch/glide.py; contracts/glide keeps the two aligned.
import type { ParamSpec } from "./piezo_engine.ts";
import { fromTravel, travel } from "./unroll.ts";

/** How often a glide moves its knob, in seconds: as the steps of a song's curves. */
export const GLIDE_STEP_S = 0.01;

/** A step of a glide: when, in seconds from its start, and the value from then on. */
export interface GlideStep {
  t: number;
  value: number;
}

/**
 * The steps from `from` to `to` over `durationS`: one every GLIDE_STEP_S, the last on the
 * value at the end, none that repeats the previous value. A knob on whole steps moves by
 * steps; a glide of no time is one step.
 */
export function glideSteps(
  param: Pick<ParamSpec, "min" | "max" | "step" | "scale">,
  from: number,
  to: number,
  durationS: number,
): GlideStep[] {
  if (!(durationS > 0)) return [{ t: 0, value: to }];
  const low = travel(param.scale, from);
  const high = travel(param.scale, to);
  const count = Math.max(1, Math.ceil(durationS / GLIDE_STEP_S - 1e-9));
  const steps: GlideStep[] = [];
  let last = from;
  for (let k = 1; k <= count; k++) {
    const t = Math.min(durationS, k * GLIDE_STEP_S);
    let value = k === count ? to : fromTravel(param.scale, low + ((high - low) * t) / durationS);
    if (param.step >= 1 && k < count) {
      value = param.min + Math.floor((value - param.min) / param.step + 0.5) * param.step;
    }
    if (value !== last) steps.push({ t, value });
    last = value;
  }
  return steps;
}
