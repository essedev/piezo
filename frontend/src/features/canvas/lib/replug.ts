// A cable pulled out of its input by its plug, as on a modular: where it lands decides the
// operations, and its rope moves with it so it never jumps. Pure; the canvas uses it.
import { cableKey, type Cable, type PortRef } from "@engine/patch";
import type { Operation } from "../../patch/lib/operations";
import { NEW_AMOUNT } from "./param-cables";
import { Rope, type Point } from "./rope";

/** The operations of a drop and the cable it leaves plugged, if any. */
export interface Replug {
  ops: Operation[];
  plugged: Cable | null;
}

/**
 * Where a pulled cable lands: back in its own input (nothing changes), in another input the
 * canvas accepts (it moves there, one undo step), anywhere else (it is unplugged). Landing on
 * a parameter it keeps its depth, or takes the one of a new cable; on an input it has none.
 */
export function replug(
  cable: Cable,
  over: PortRef | null,
  valid: boolean,
  intoParam = false,
): Replug {
  if (over && over.module === cable.to.module && over.port === cable.to.port) {
    return { ops: [], plugged: cable };
  }
  const disconnect: Operation = { op: "disconnect", from: cable.from, to: cable.to };
  if (!over || !valid) return { ops: [disconnect], plugged: null };
  const moved: Cable = { from: cable.from, to: over };
  if (intoParam) moved.amount = cable.amount ?? NEW_AMOUNT;
  return { ops: [disconnect, { op: "connect", ...moved }], plugged: moved };
}

/**
 * The ropes of the cables on the canvas, by cable key. A cable's edge goes away while its
 * plug is held and comes back under a new key when it lands on another input: the rope
 * outlives both, so it keeps swinging from where it was.
 */
export class CableRopes {
  private ropes = new Map<string, Rope>();
  private heldRope: Rope | null = null;

  /** The rope a cable already has, or a new one at rest between its plugs. */
  ropeFor(key: string, a: Point, b: Point): Rope {
    const known = this.ropes.get(key);
    if (known) return known;
    const rope = new Rope(a, b);
    rope.settle();
    return rope;
  }

  /** Records the rope of a cable on the canvas. */
  attach(key: string, rope: Rope): void {
    this.ropes.set(key, rope);
  }

  /** Forgets a cable's rope, unless another one already took its key. */
  detach(key: string, rope: Rope): void {
    if (this.ropes.get(key) === rope) this.ropes.delete(key);
  }

  /** Takes a cable's rope off the canvas: it hangs from the pointer until it lands. */
  hold(key: string): void {
    this.heldRope = this.ropes.get(key) ?? null;
    this.ropes.delete(key);
  }

  /** The rope hanging from the pointer, while a plug is held. */
  get held(): Rope | null {
    return this.heldRope;
  }

  /** Lets go of the held rope: it goes to the cable it plugs, or away with an unplugged one. */
  land(plugged: Cable | null): void {
    if (this.heldRope && plugged) this.ropes.set(cableKey(plugged), this.heldRope);
    this.heldRope = null;
  }
}
