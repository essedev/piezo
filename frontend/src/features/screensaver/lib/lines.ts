// Glowing geometry built on the CPU each frame and drawn in one call: plain lines, star-like
// points and opaque fills, in clip space. Lines and points add light; a fill covers what lies
// behind it, so ridges can hide the ones further back.
import type { Gl, Program } from "./gl";
import { GLOW_FS, GLOW_VS } from "./shaders";

type Rgb = readonly [number, number, number];
type Point = readonly [number, number];

const STRIDE = 9; // position 2, color and alpha 4, shape 3
const PLAIN = 150;
const FILL = 250;
const STAR = 0;

export class Lines {
  private data = new Float32Array(STRIDE * 6 * 4096);
  private n = 0;
  private readonly buffer: WebGLBuffer;
  private readonly vao: WebGLVertexArrayObject;
  private readonly program: Program;

  private readonly g: Gl;

  constructor(g: Gl) {
    this.g = g;
    const gl = g.gl;
    this.program = g.program(GLOW_VS, GLOW_FS);
    this.buffer = gl.createBuffer();
    this.vao = gl.createVertexArray();
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, STRIDE * 4, 0);
    gl.enableVertexAttribArray(1);
    gl.vertexAttribPointer(1, 4, gl.FLOAT, false, STRIDE * 4, 8);
    gl.enableVertexAttribArray(2);
    gl.vertexAttribPointer(2, 3, gl.FLOAT, false, STRIDE * 4, 24);
    gl.bindVertexArray(null);
  }

  private vertex(x: number, y: number, c: Rgb, a: number, sx: number, sy: number, kind: number) {
    if ((this.n + 1) * STRIDE > this.data.length) {
      const grown = new Float32Array(this.data.length * 2);
      grown.set(this.data);
      this.data = grown;
    }
    const at = this.n * STRIDE;
    this.data[at] = x;
    this.data[at + 1] = y;
    this.data[at + 2] = c[0];
    this.data[at + 3] = c[1];
    this.data[at + 4] = c[2];
    this.data[at + 5] = a;
    this.data[at + 6] = sx;
    this.data[at + 7] = sy;
    this.data[at + 8] = kind;
    this.n++;
  }

  private quad(q: Point[], c: Rgb, a: number, shapes: Point[], kind: number) {
    for (const k of [0, 1, 2, 0, 2, 3])
      this.vertex(q[k][0], q[k][1], c, a, shapes[k][0], shapes[k][1], kind);
  }

  /** A polyline wpx pixels wide; alpha per segment or one for all. */
  strip(pts: Point[], wpx: number, c: Rgb, alpha: number | number[]): void {
    const { W, H } = this.g;
    for (let i = 0; i < pts.length - 1; i++) {
      const a = typeof alpha === "number" ? alpha : alpha[i];
      if (a <= 0.002) continue;
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      const dx = ((x1 - x0) * W) / 2;
      const dy = ((y1 - y0) * H) / 2;
      const l = Math.hypot(dx, dy) || 1;
      const nx = ((-dy / l) * wpx * 2) / W;
      const ny = ((dx / l) * wpx * 2) / H;
      this.quad(
        [
          [x0 - nx, y0 - ny],
          [x1 - nx, y1 - ny],
          [x1 + nx, y1 + ny],
          [x0 + nx, y0 + ny],
        ],
        c,
        a,
        [
          [-1, 0],
          [-1, 1],
          [1, 1],
          [1, 0],
        ],
        PLAIN,
      );
    }
  }

  /** The ground under a polyline down to `base`, in a solid color. */
  fill(pts: Point[], base: number, c: Rgb): void {
    const flat: Point[] = [
      [0, 0],
      [0, 0],
      [0, 0],
      [0, 0],
    ];
    for (let i = 0; i < pts.length - 1; i++) {
      const [x0, y0] = pts[i];
      const [x1, y1] = pts[i + 1];
      this.quad(
        [
          [x0, y0],
          [x1, y1],
          [x1, base],
          [x0, base],
        ],
        c,
        1,
        flat,
        FILL,
      );
    }
  }

  /** A glowing point of radius r (clip units, vertical), as bright as alpha. */
  star(x: number, y: number, r: number, c: Rgb, alpha: number): void {
    const rx = (r * this.g.H) / this.g.W;
    this.quad(
      [
        [x - rx, y - r],
        [x + rx, y - r],
        [x + rx, y + r],
        [x - rx, y + r],
      ],
      c,
      alpha,
      [
        [-1, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ],
      STAR,
    );
  }

  /** Draws everything gathered into the bound target and starts over. */
  flush(time: number): void {
    if (!this.n) return;
    const gl = this.g.gl;
    gl.useProgram(this.program.p);
    gl.uniform1f(this.program.u.uTime, time);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE_MINUS_SRC_ALPHA);
    gl.bindVertexArray(this.vao);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, this.data.subarray(0, this.n * STRIDE), gl.STREAM_DRAW);
    gl.drawArrays(gl.TRIANGLES, 0, this.n);
    gl.disable(gl.BLEND);
    this.n = 0;
  }
}
