// Particles kept on the GPU in two buffers per attribute, advanced by transform feedback from
// one to the other each frame: C's field and F's flow.
import type { Gl, Program } from "../gl";
import type { Music } from "../music";

export class Particles {
  private readonly sets: {
    buffers: WebGLBuffer[];
    update: WebGLVertexArrayObject;
    draw: WebGLVertexArrayObject;
  }[];
  private readonly feedback: WebGLTransformFeedback;
  private current = 0;

  // sizes: floats per particle of each attribute (location 0, 1...); only the first is drawn.
  private readonly g: Gl;
  readonly count: number;

  constructor(g: Gl, count: number, sizes: number[], init: (attribute: number) => Float32Array) {
    this.g = g;
    this.count = count;
    const gl = g.gl;
    this.feedback = gl.createTransformFeedback();
    this.sets = [0, 1].map(() => {
      const buffers = sizes.map((_, a) => {
        const b = gl.createBuffer();
        gl.bindBuffer(gl.ARRAY_BUFFER, b);
        gl.bufferData(gl.ARRAY_BUFFER, init(a), gl.DYNAMIC_COPY);
        return b;
      });
      const update = gl.createVertexArray();
      gl.bindVertexArray(update);
      sizes.forEach((size, a) => {
        gl.bindBuffer(gl.ARRAY_BUFFER, buffers[a]);
        gl.enableVertexAttribArray(a);
        gl.vertexAttribPointer(a, size, gl.FLOAT, false, 0, 0);
      });
      const draw = gl.createVertexArray();
      gl.bindVertexArray(draw);
      gl.bindBuffer(gl.ARRAY_BUFFER, buffers[0]);
      gl.enableVertexAttribArray(0);
      gl.vertexAttribPointer(0, sizes[0], gl.FLOAT, false, 0, 0);
      return { buffers, update, draw };
    });
    gl.bindVertexArray(null);
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
  }

  /** One step of the update program, from the current buffers into the others. */
  advance(update: Program, m: Music, setup: (u: Program["u"]) => void): void {
    const gl = this.g.gl;
    const src = this.sets[this.current];
    const dst = this.sets[1 - this.current];
    gl.useProgram(update.p);
    this.g.setMusic(update, m);
    setup(update.u);
    gl.enable(gl.RASTERIZER_DISCARD);
    // A buffer written by transform feedback must not stay bound anywhere else.
    gl.bindBuffer(gl.ARRAY_BUFFER, null);
    gl.bindVertexArray(src.update);
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, this.feedback);
    dst.buffers.forEach((b, i) => gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, i, b));
    gl.beginTransformFeedback(gl.POINTS);
    gl.drawArrays(gl.POINTS, 0, this.count);
    gl.endTransformFeedback();
    dst.buffers.forEach((_, i) => gl.bindBufferBase(gl.TRANSFORM_FEEDBACK_BUFFER, i, null));
    gl.bindTransformFeedback(gl.TRANSFORM_FEEDBACK, null);
    gl.disable(gl.RASTERIZER_DISCARD);
    gl.bindVertexArray(null);
    this.current = 1 - this.current;
  }

  /** The particles as additive points, with the draw program already in use. */
  drawPoints(): void {
    const gl = this.g.gl;
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.ONE, gl.ONE);
    gl.bindVertexArray(this.sets[this.current].draw);
    gl.drawArrays(gl.POINTS, 0, this.count);
    gl.bindVertexArray(null);
    gl.disable(gl.BLEND);
  }
}
