// The WebGL2 frame every scene draws into: float targets, full-screen passes, the music as
// uniforms, and the post-processing (bloom at half and quarter size, tone mapping, grain, the
// fade between scenes).
import { BLUR_FS, BRIGHT_FS, FADE_FS, FINAL_FS, FULL } from "./shaders";
import type { Music } from "./music";

/** A compiled program and its uniforms by name ("uBands" for an array). */
export interface Program {
  p: WebGLProgram;
  u: Record<string, WebGLUniformLocation>;
}

/** A texture to draw into. */
export interface Target {
  tex: WebGLTexture;
  fb: WebGLFramebuffer;
  w: number;
  h: number;
}

/** How a scene's picture is finished: what blooms, how much, how bright. */
export interface Look {
  threshold: number;
  bloom: number;
  exposure: number;
}

export class Gl {
  readonly gl: WebGL2RenderingContext;
  W = 0;
  H = 0;
  dpr = 1;
  scene!: Target;
  private trailA!: Target;
  private trailB!: Target;
  private trail = 0;
  private b1!: Target;
  private b1t!: Target;
  private b2!: Target;
  private b2t!: Target;
  private readonly floatOk: boolean;
  private readonly empty: WebGLVertexArrayObject;
  private readonly fade: Program;
  private readonly bright: Program;
  private readonly blur: Program;
  private readonly final: Program;

  readonly canvas: HTMLCanvasElement;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    const gl = canvas.getContext("webgl2", { antialias: false, alpha: false });
    if (!gl) throw new Error("WebGL2 non disponibile");
    this.gl = gl;
    this.floatOk = !!gl.getExtension("EXT_color_buffer_float");
    gl.getExtension("OES_texture_float_linear");
    this.empty = gl.createVertexArray();
    this.fade = this.program(FULL, FADE_FS);
    this.bright = this.program(FULL, BRIGHT_FS);
    this.blur = this.program(FULL, BLUR_FS);
    this.final = this.program(FULL, FINAL_FS);
  }

  /** A program from its two stages; varyings for a transform-feedback pass. */
  program(vs: string, fs: string, varyings?: string[]): Program {
    const gl = this.gl;
    const compile = (type: number, src: string) => {
      const s = gl.createShader(type)!;
      gl.shaderSource(s, src);
      gl.compileShader(s);
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
        throw new Error(gl.getShaderInfoLog(s) ?? "");
      return s;
    };
    const p = gl.createProgram();
    gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
    gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
    if (varyings) gl.transformFeedbackVaryings(p, varyings, gl.SEPARATE_ATTRIBS);
    gl.linkProgram(p);
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? "");
    const u: Record<string, WebGLUniformLocation> = {};
    const count = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS) as number;
    for (let i = 0; i < count; i++) {
      const info = gl.getActiveUniform(p, i)!;
      const location = gl.getUniformLocation(p, info.name);
      if (location) u[info.name.replace("[0]", "")] = location;
    }
    return { p, u };
  }

  private target(w: number, h: number): Target {
    const gl = this.gl;
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    const internal = this.floatOk ? gl.RGBA16F : gl.RGBA8;
    const type = this.floatOk ? gl.HALF_FLOAT : gl.UNSIGNED_BYTE;
    gl.texImage2D(gl.TEXTURE_2D, 0, internal, w, h, 0, gl.RGBA, type, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, tex, 0);
    return { tex, fb, w, h };
  }

  /** Follows the window: targets at its size, at most 1.5 pixels per CSS pixel. */
  resize(): void {
    this.dpr = Math.min(devicePixelRatio || 1, 1.5);
    const w = Math.floor(this.canvas.clientWidth * this.dpr);
    const h = Math.floor(this.canvas.clientHeight * this.dpr);
    if (w === this.W && h === this.H) return;
    this.W = w;
    this.H = h;
    this.canvas.width = w;
    this.canvas.height = h;
    this.scene = this.target(w, h);
    this.trailA = this.target(w, h);
    this.trailB = this.target(w, h);
    this.b1 = this.target(w >> 1, h >> 1);
    this.b1t = this.target(w >> 1, h >> 1);
    this.b2 = this.target(w >> 2, h >> 2);
    this.b2t = this.target(w >> 2, h >> 2);
  }

  /** The music and the size as uniforms, for those the program has. */
  setMusic(pr: Program, m: Music): void {
    const gl = this.gl;
    const u = pr.u;
    if (u.uTime) gl.uniform1f(u.uTime, m.time);
    if (u.uLevel) gl.uniform1f(u.uLevel, Math.min(1, m.level));
    if (u.uOnset) gl.uniform1f(u.uOnset, m.onset);
    if (u.uCentroid) gl.uniform1f(u.uCentroid, m.centroid);
    if (u.uHue) gl.uniform1f(u.uHue, m.hue);
    if (u.uHueAmt) gl.uniform1f(u.uHueAmt, m.hueAmt);
    if (u.uBands) gl.uniform4fv(u.uBands, m.bands);
    if (u.uRes) gl.uniform2f(u.uRes, this.W, this.H);
  }

  /** A full-screen pass into a target (the screen when null). */
  fullscreen(pr: Program, dest: Target | null, m: Music | null, setup?: (u: Program["u"]) => void) {
    const gl = this.gl;
    gl.useProgram(pr.p);
    gl.bindFramebuffer(gl.FRAMEBUFFER, dest ? dest.fb : null);
    gl.viewport(0, 0, dest ? dest.w : this.W, dest ? dest.h : this.H);
    if (m) this.setMusic(pr, m);
    setup?.(pr.u);
    gl.bindVertexArray(this.empty);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
  }

  bindTex(unit: number, tex: WebGLTexture, location: WebGLUniformLocation): void {
    const gl = this.gl;
    gl.activeTexture(gl.TEXTURE0 + unit);
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.uniform1i(location, unit);
  }

  /** The scene target, cleared to a color, bound for drawing. */
  clearScene(c: readonly number[]): Target {
    const gl = this.gl;
    gl.bindFramebuffer(gl.FRAMEBUFFER, this.scene.fb);
    gl.viewport(0, 0, this.W, this.H);
    gl.clearColor(c[0], c[1], c[2], 1);
    gl.clear(gl.COLOR_BUFFER_BIT);
    return this.scene;
  }

  /** The last frame faded by `keep`, then draw() on top, bound: trails and phosphor. */
  withTrails(keep: number, draw: () => void): Target {
    const prev = this.trail ? this.trailB : this.trailA;
    const next = this.trail ? this.trailA : this.trailB;
    this.fullscreen(this.fade, next, null, (u) => {
      this.bindTex(0, prev.tex, u.uTex);
      this.gl.uniform1f(u.uKeep, keep);
    });
    draw();
    this.trail = 1 - this.trail;
    return next;
  }

  /** Bloom, tone mapping and grain from a scene's picture to the screen. */
  finish(picture: Target, look: Look, time: number, fade: number): void {
    const gl = this.gl;
    const bloomFrom = (src: Target, a: Target, b: Target, threshold: number) => {
      this.fullscreen(this.bright, a, null, (u) => {
        this.bindTex(0, src.tex, u.uTex);
        gl.uniform1f(u.uThreshold, threshold);
      });
      this.fullscreen(this.blur, b, null, (u) => {
        this.bindTex(0, a.tex, u.uTex);
        gl.uniform2f(u.uStep, 1 / a.w, 0);
      });
      this.fullscreen(this.blur, a, null, (u) => {
        this.bindTex(0, b.tex, u.uTex);
        gl.uniform2f(u.uStep, 0, 1 / a.h);
      });
    };
    bloomFrom(picture, this.b1, this.b1t, look.threshold);
    bloomFrom(this.b1, this.b2, this.b2t, 0);
    this.fullscreen(this.final, null, null, (u) => {
      this.bindTex(0, picture.tex, u.uScene);
      this.bindTex(1, this.b1.tex, u.uBloom1);
      this.bindTex(2, this.b2.tex, u.uBloom2);
      gl.uniform1f(u.uBloom, look.bloom);
      gl.uniform1f(u.uExposure, look.exposure);
      gl.uniform1f(u.uTime, time);
      gl.uniform1f(u.uFade, fade);
    });
  }
}
