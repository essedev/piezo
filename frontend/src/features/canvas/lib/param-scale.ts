import type { ParamSpec } from "@engine/piezo_engine";
import { noteName } from "../../../lib/notes";

/** Whether a parameter is an on/off switch rather than a continuous control. */
export function isSwitch(spec: ParamSpec): boolean {
  // A choice of two named values is a knob that shows the names, not a yes or no.
  return spec.min === 0 && spec.max === 1 && spec.step === 1 && spec.options.length === 0;
}

/** The value snapped to the parameter's step when the step is whole (semitones, steps). */
export function snap(spec: ParamSpec, value: number): number {
  if (spec.step < 1) return value;
  return Math.min(spec.max, Math.max(spec.min, Math.round(value / spec.step) * spec.step));
}

// Normalized position (0..1) of a value and back, logarithmic where the parameter asks for it.
export function toNormalized(spec: ParamSpec, value: number): number {
  const t =
    spec.scale === "log" && spec.min > 0
      ? Math.log(value / spec.min) / Math.log(spec.max / spec.min)
      : (value - spec.min) / (spec.max - spec.min);
  return Math.min(1, Math.max(0, t));
}

export function fromNormalized(spec: ParamSpec, t: number): number {
  const clamped = Math.min(1, Math.max(0, t));
  if (spec.scale === "log" && spec.min > 0) return spec.min * (spec.max / spec.min) ** clamped;
  return spec.min + (spec.max - spec.min) * clamped;
}

// Three significant digits at most, so 5 ms reads 0.005 and not 0.00.
export function formatValue(spec: ParamSpec, value: number): string {
  // Semitones from middle C read as note names: 7 is G4. The unit comes from the catalog, in
  // the language it was read in.
  if (spec.unit === "nota" || spec.unit === "note") return noteName(60 + Math.round(value));
  // A choice reads as the name of its value.
  const option = spec.options[Math.round((value - spec.min) / (spec.step || 1))];
  if (option !== undefined) return option;
  if (spec.step >= 1)
    return spec.unit ? `${Math.round(value)} ${spec.unit}` : `${Math.round(value)}`;
  const size = Math.abs(value);
  const digits = size >= 100 ? 0 : size >= 10 ? 1 : size >= 1 || size === 0 ? 2 : 3;
  return spec.unit ? `${value.toFixed(digits)} ${spec.unit}` : value.toFixed(digits);
}
