// A patch cable as a hanging rope: Verlet points under gravity, held at both plugs by
// fixed-length links. Pure and framework-free; the edge component draws it.

export interface Point {
  x: number;
  y: number;
}

const SEGMENTS = 16;
const GRAVITY = 0.45; // px per frame squared, in canvas units
const DAMPING = 0.965;
const ITERATIONS = 24;
// Cables are longer than the gap they bridge, so they sag even between close jacks.
const SLACK_RATIO = 1.06;
const SLACK_MIN = 70;
const REST_SPEED = 0.03; // px per frame: below this for a while, the rope is at rest
const REST_FRAMES = 20;

export class Rope {
  private points: Point[];
  private previous: Point[];
  private segment = 0;
  private quietFrames = 0;

  constructor(a: Point, b: Point) {
    this.points = hangingShape(a, b);
    this.previous = this.points.map((p) => ({ ...p }));
    this.fitLength(a, b);
  }

  // Moves the plugs; the rope follows on the next steps.
  setEnds(a: Point, b: Point): void {
    this.points[0] = { ...a };
    this.points[SEGMENTS] = { ...b };
    this.fitLength(a, b);
    this.quietFrames = 0;
  }

  // One frame of simulation; false once the rope has come to rest.
  step(): boolean {
    let fastest = 0;
    for (let i = 1; i < SEGMENTS; i++) {
      const p = this.points[i];
      const q = this.previous[i];
      const vx = (p.x - q.x) * DAMPING;
      const vy = (p.y - q.y) * DAMPING;
      q.x = p.x;
      q.y = p.y;
      p.x += vx;
      p.y += vy + GRAVITY;
      fastest = Math.max(fastest, Math.abs(vx), Math.abs(vy));
    }
    for (let k = 0; k < ITERATIONS; k++) this.constrain();
    this.quietFrames = fastest < REST_SPEED ? this.quietFrames + 1 : 0;
    return this.quietFrames < REST_FRAMES;
  }

  // Settles without animation, for reduced motion and for the first paint.
  settle(maxFrames = 400): void {
    for (let i = 0; i < maxFrames && this.step(); i++);
  }

  // A smooth SVG path through the points (quadratic curves between midpoints).
  path(): string {
    const p = this.points;
    let d = `M ${p[0].x.toFixed(1)} ${p[0].y.toFixed(1)}`;
    for (let i = 1; i < p.length - 1; i++) {
      const mx = (p[i].x + p[i + 1].x) / 2;
      const my = (p[i].y + p[i + 1].y) / 2;
      d += ` Q ${p[i].x.toFixed(1)} ${p[i].y.toFixed(1)} ${mx.toFixed(1)} ${my.toFixed(1)}`;
    }
    const last = p[p.length - 1];
    return `${d} L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  }

  // The direction the cable leaves a plug, in degrees: from the end toward the rope's second
  // point past it. Oriented plugs turn with it.
  endAngle(end: "start" | "end"): number {
    const p = this.points;
    const [at, toward] = end === "start" ? [p[0], p[2]] : [p[SEGMENTS], p[SEGMENTS - 2]];
    return (Math.atan2(toward.y - at.y, toward.x - at.x) * 180) / Math.PI;
  }

  lowestY(): number {
    return Math.max(...this.points.map((p) => p.y));
  }

  private fitLength(a: Point, b: Point): void {
    const gap = Math.hypot(b.x - a.x, b.y - a.y);
    this.segment = (gap * SLACK_RATIO + SLACK_MIN) / SEGMENTS;
  }

  private constrain(): void {
    const p = this.points;
    for (let i = 0; i < SEGMENTS; i++) {
      const a = p[i];
      const b = p[i + 1];
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const distance = Math.hypot(dx, dy) || 1e-6;
      const error = (distance - this.segment) / distance;
      // The plugs are fixed: their link is corrected entirely on the free point.
      const wa = i === 0 ? 0 : i + 1 === SEGMENTS ? 1 : 0.5;
      const wb = i + 1 === SEGMENTS ? 0 : i === 0 ? 1 : 0.5;
      a.x += dx * error * wa;
      a.y += dy * error * wa;
      b.x -= dx * error * wb;
      b.y -= dy * error * wb;
    }
  }
}

// Starting shape: a parabola below the straight line, close to where the rope will rest.
function hangingShape(a: Point, b: Point): Point[] {
  const gap = Math.hypot(b.x - a.x, b.y - a.y);
  const sag = 0.35 * (gap * (SLACK_RATIO - 1) + SLACK_MIN) + gap * 0.12;
  return Array.from({ length: SEGMENTS + 1 }, (_, i) => {
    const t = i / SEGMENTS;
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t + 4 * sag * t * (1 - t),
    };
  });
}
