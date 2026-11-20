// GLSL of the screensaver's scenes and of the post-processing (bloom, tone mapping, grain).
// Ported from the concept docs/concepts/concept-c-salvaschermo.html, where they were chosen.

/** A triangle that covers the screen, for full-screen passes. */
export const FULL = `#version 300 es
const vec2 P[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));
out vec2 uv;
void main() { vec2 p = P[gl_VertexID]; uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;

/** The music as uniforms, and helpers every fragment scene shares. */
export const COMMON = `
uniform float uTime, uLevel, uOnset, uCentroid, uHue, uHueAmt;
uniform vec4 uBands[8];
uniform vec2 uRes;
float band(int i) { return uBands[i >> 2][i & 3]; }
float bandAt(float x) { float f = clamp(x, 0.0, 1.0) * 31.0; int i = int(f); return mix(band(i), band(min(i + 1, 31)), fract(f)); }
vec3 hsv(float h, float s, float v) { vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v * mix(vec3(1.0), k, s); }
float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
// The harmony as a color: hue from the circle of fifths, saturation from how clear it is.
vec3 harmony(float shift, float v) { return hsv(fract(uHue + shift), 0.35 + 0.45 * uHueAmt, v); }`;

/** A: a hexagonal quartz and five shards, hit exactly as convex polytopes, with dispersion. */
export const CRYSTAL = `#version 300 es
precision highp float;
in vec2 uv; out vec4 o;
${COMMON}
const float PI = 3.14159265;
vec3 planeN(int i) {
  float a = float(i % 6) * PI / 3.0 + PI / 6.0;
  if (i < 6) return vec3(cos(a), 0.0, sin(a));
  if (i < 12) return normalize(vec3(cos(a), 0.75, sin(a)));
  return normalize(vec3(cos(a), -0.75, sin(a)));
}
float planeD(int i) {
  if (i < 6) return 0.48;
  vec3 n = planeN(i);
  return i < 12 ? n.y * 1.35 : -n.y * 1.15;
}
// Entry and exit along a ray in the crystal's own space; ids of the faces crossed.
bool hitCrystal(vec3 ro, vec3 rd, out float tin, out float tout, out int idIn, out int idOut) {
  tin = -1e9; tout = 1e9; idIn = 0; idOut = 0;
  for (int i = 0; i < 18; i++) {
    vec3 n = planeN(i); float d = planeD(i);
    float dn = dot(n, rd), dist = d - dot(n, ro);
    if (abs(dn) < 1e-6) { if (dist < 0.0) return false; continue; }
    float t = dist / dn;
    if (dn < 0.0) { if (t > tin) { tin = t; idIn = i; } }
    else { if (t < tout) { tout = t; idOut = i; } }
  }
  return tin < tout && tout > 0.0;
}
// How close a surface point is to an edge: the second face nearest the point.
float edgeness(vec3 p, int id) {
  float second = -1e9;
  for (int i = 0; i < 18; i++) { if (i == id) continue; second = max(second, dot(planeN(i), p) - planeD(i)); }
  return 1.0 - smoothstep(0.0, 0.035, -second);
}
mat3 rot(vec3 a) {
  float cx = cos(a.x), sx = sin(a.x), cy = cos(a.y), sy = sin(a.y), cz = cos(a.z), sz = sin(a.z);
  return mat3(cy, 0, -sy, 0, 1, 0, sy, 0, cy) * mat3(1, 0, 0, 0, cx, sx, 0, -sx, cx) * mat3(cz, sz, 0, -sz, cz, 0, 0, 0, 1);
}
vec3 env(vec3 d) {
  float y = d.y * 0.5 + 0.5;
  vec3 c = mix(vec3(0.002, 0.002, 0.003), vec3(0.01, 0.01, 0.014), y);
  // Two tall softboxes: the long clean highlights that make an edge read as glass.
  float az = atan(d.z, d.x);
  for (int i = 0; i < 2; i++) {
    float at = uTime * 0.03 + float(i) * PI;
    float strip = smoothstep(0.09, 0.0, abs(sin(az - at))) * smoothstep(-0.3, 0.5, d.y);
    c += vec3(0.95, 0.97, 1.0) * strip * (0.9 + 1.5 * uLevel);
  }
  for (int i = 0; i < 6; i++) {
    float a = uTime * 0.05 + float(i) * PI / 3.0;
    vec3 L = normalize(vec3(cos(a), 0.45 * sin(a * 1.7 + float(i)), sin(a)));
    float b = band(3 + i * 5);
    float s = pow(max(dot(d, L), 0.0), 60.0 + 120.0 * (1.0 - b));
    c += hsv(fract(uHue + float(i) * 0.06 - 0.12), 0.25 + 0.4 * uHueAmt, 1.0) * s * (1.0 + 7.0 * b * b);
  }
  c += vec3(1.0, 0.9, 0.8) * pow(max(dot(d, normalize(vec3(0.25, 1.0, 0.35))), 0.0), 120.0) * (2.0 + 8.0 * uOnset);
  return c;
}
struct Body { vec3 pos; mat3 r; float scale; float energy; };
Body bodyOf(int k) {
  Body b;
  if (k == 0) {
    b.pos = vec3(0.0, 0.05 * sin(uTime * 0.4), 0.0);
    b.r = rot(vec3(0.32 + 0.12 * sin(uTime * 0.07), uTime * 0.11, 0.08 * sin(uTime * 0.05)));
    b.scale = 1.0 + 0.05 * uOnset + 0.08 * uLevel;
    b.energy = uLevel;
  } else {
    float a = uTime * (0.09 + 0.02 * float(k)) + float(k) * 1.2566;
    float r = 1.55 + 0.18 * sin(uTime * 0.2 + float(k));
    b.pos = vec3(cos(a) * r, 0.45 * sin(a * 1.6 + float(k)), sin(a) * r * 0.75);
    b.r = rot(vec3(uTime * 0.3 + float(k), uTime * 0.21 * float(k), float(k)));
    float e = bandAt(float(k) / 6.0);
    b.scale = 0.2 + 0.05 * float(k % 3) + 0.08 * e;
    b.energy = e;
  }
  return b;
}
void main() {
  vec2 p = (2.0 * gl_FragCoord.xy - uRes) / uRes.y;
  vec3 ro = vec3(0.0, 0.1, 4.6);
  vec3 rd = normalize(vec3(p, -2.1));
  vec3 col = env(rd) * 0.08;
  // Faint dust that drifts up through the light.
  vec2 g = gl_FragCoord.xy / 3.0 + vec2(0.0, -uTime * 6.0);
  float star = step(0.9985, hash(floor(g))) * (0.4 + 0.6 * sin(uTime * 2.0 + hash(floor(g) + 1.0) * 6.28));
  col += vec3(0.7, 0.75, 0.9) * star * 0.25;
  float best = 1e9;
  for (int k = 0; k < 6; k++) {
    Body b = bodyOf(k);
    mat3 inv = transpose(b.r);
    vec3 lo = inv * (ro - b.pos) / b.scale, ld = inv * rd;
    float tin, tout; int idIn, idOut;
    if (!hitCrystal(lo, ld, tin, tout, idIn, idOut) || tin < 0.0) continue;
    float tw = tin * b.scale;
    if (tw > best) continue;
    best = tw;
    vec3 hp = lo + ld * tin;
    vec3 n = planeN(idIn);
    float cosi = clamp(-dot(ld, n), 0.0, 1.0);
    float fres = 0.04 + 0.96 * pow(1.0 - cosi, 5.0);
    vec3 refl = env(b.r * reflect(ld, n));
    // Dispersion: three wavelengths, three indices, three paths through the crystal.
    vec3 thru = vec3(0.0);
    float thick = 0.0;
    for (int c = 0; c < 3; c++) {
      float ior = 1.5 + 0.035 * float(c) * (0.6 + uLevel);
      vec3 r1 = refract(ld, n, 1.0 / ior);
      float t2, t3; int i2, i3;
      hitCrystal(hp + r1 * 1e-3, r1, t2, t3, i2, i3);
      vec3 ep = hp + r1 * t3;
      vec3 n2 = -planeN(i3);
      vec3 r2 = refract(r1, n2, ior);
      if (dot(r2, r2) < 1e-6) r2 = reflect(r1, n2);
      thru[c] = env(b.r * r2)[c];
      thick += t3 / 3.0;
    }
    float faceBand = bandAt(float(idIn) / 18.0);
    vec3 glow = harmony(float(idIn) * 0.015, 1.0) * (0.015 + 0.45 * faceBand * faceBand + 0.25 * b.energy) * thick;
    vec3 c = mix(thru * vec3(0.94, 0.96, 1.0) + glow, refl, fres);
    float edge = edgeness(hp, idIn);
    c += harmony(0.02, 1.0) * edge * (0.05 + 1.6 * uOnset + 0.4 * faceBand);
    col = c;
  }
  // A soft floor of light under the crystal.
  col += harmony(-0.05, 0.6) * exp(-length(p - vec2(0.0, -1.15)) * 3.2) * (0.015 + 0.08 * uLevel);
  o = vec4(col, 1.0);
}`;

/** Glowing quads built on the CPU: stars, filaments, plain lines and opaque fills. */
export const GLOW_VS = `#version 300 es
layout(location = 0) in vec2 aPos;
layout(location = 1) in vec4 aCol;
layout(location = 2) in vec3 aShape;
out vec4 vCol; out vec3 vShape;
void main() { vCol = aCol; vShape = aShape; gl_Position = vec4(aPos, 0.0, 1.0); }`;

/** Glowing quads built on the CPU: stars, filaments, plain lines and opaque fills. */
export const GLOW_FS = `#version 300 es
precision highp float;
in vec4 vCol; in vec3 vShape; out vec4 o;
uniform float uTime;
void main() {
  float i;
  if (vShape.z > 199.0) { o = vec4(vCol.rgb, 1.0); return; }
  if (vShape.z > 99.0) {
    // A plain line: a thin core and a soft glow, no pulses.
    i = exp(-vShape.x * vShape.x * 7.0) + 0.22 * exp(-abs(vShape.x) * 2.5);
    o = vec4(vCol.rgb * vCol.a * i, 0.0);
    return;
  }
  if (vShape.z < 0.5) {
    // A star: a hot core and a wide halo; shape.xy runs from -1 to 1 across the quad.
    float r = length(vShape.xy);
    i = exp(-r * r * 9.0) * 1.6 + exp(-r * 3.2) * 0.35;
    i *= smoothstep(1.0, 0.7, r);
  } else {
    // A filament: shape.x across (-1..1), shape.y along (0..1), pulses running to the input.
    float across = exp(-vShape.x * vShape.x * 5.0);
    float pulse = pow(0.5 + 0.5 * sin((vShape.y * 7.0 - uTime * vShape.z * 0.9) * 6.2832), 14.0);
    i = across * (0.18 + 1.5 * pulse);
  }
  o = vec4(vCol.rgb * vCol.a * i, 0.0);
}`;

/** C: the particle field advanced by transform feedback. */
export const PART_UPDATE = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
layout(location = 1) in vec3 aVel;
out vec3 oPos; out vec3 oVel;
uniform float uTime, uDt, uLevel, uOnset, uCentroid;
uniform vec4 uBands[8];
float band(int i) { return uBands[i >> 2][i & 3]; }
float h(float n) { return fract(sin(n) * 43758.5453); }
vec3 flow(vec3 p, float t) {
  return vec3(sin(p.y * 1.7 + t * 0.31) + cos(p.z * 2.3 - t * 0.17),
              sin(p.z * 1.9 + t * 0.23) + cos(p.x * 2.1 + t * 0.29),
              sin(p.x * 2.2 - t * 0.19) + cos(p.y * 1.6 + t * 0.27));
}
void main() {
  float id = float(gl_VertexID);
  int b = gl_VertexID % 32;
  float e = band(b);
  vec3 p = aPos, v = aVel;
  float r = length(p) + 1e-4;
  vec3 radial = p / r;
  float shell = 0.75 + 0.55 * uLevel + 0.35 * e;
  v += flow(p * (0.9 + 0.4 * uCentroid), uTime) * uDt * (0.35 + 1.4 * e);
  v += radial * (shell - r) * uDt * 1.6;
  v += radial * uOnset * uDt * (2.0 + 4.0 * e) * step(0.5, h(id + floor(uTime * 8.0)));
  v += cross(vec3(0.0, 1.0, 0.0), radial) * uDt * (0.25 + 0.6 * uCentroid);
  v *= exp(-uDt * 1.6);
  p += v * uDt;
  if (r > 4.0 || h(id * 1.37 + uTime) < 0.0006) {
    float z = h(id * 0.73 + uTime) * 2.0 - 1.0, a = h(id * 1.91 + uTime) * 6.2832;
    p = vec3(sqrt(1.0 - z * z) * cos(a), z, sqrt(1.0 - z * z) * sin(a)) * 0.8;
    v = vec3(0.0);
  }
  oPos = p; oVel = v;
}`;

/** The fragment stage of a transform-feedback pass, which never rasterizes. */
export const PART_FAKE_FS = `#version 300 es
precision highp float; out vec4 o; void main() { o = vec4(0.0); }`;

/** C: the particles drawn as points. */
export const PART_DRAW_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform float uTime, uHue, uHueAmt, uLevel, uAspect, uDpr;
uniform vec4 uBands[8];
out vec3 vCol;
float band(int i) { return uBands[i >> 2][i & 3]; }
vec3 hsv(float h, float s, float v) { vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v * mix(vec3(1.0), k, s); }
void main() {
  float a = uTime * 0.06, c = cos(a), s = sin(a);
  vec3 p = vec3(c * aPos.x + s * aPos.z, aPos.y, -s * aPos.x + c * aPos.z);
  float tilt = 0.35, ct = cos(tilt), st = sin(tilt);
  p = vec3(p.x, ct * p.y - st * p.z, st * p.y + ct * p.z);
  float z = p.z + 3.4;
  gl_Position = vec4(p.x * 1.9 / z / uAspect, p.y * 1.9 / z, 0.0, 1.0);
  int b = gl_VertexID % 32;
  float e = band(b);
  gl_PointSize = uDpr * (1.0 + 1.4 * e) * 3.0 / z;
  vCol = hsv(fract(uHue + float(b) / 32.0 * 0.22 - 0.11), 0.4 + 0.45 * uHueAmt, 0.012 + 0.07 * e + 0.03 * uLevel);
}`;

/** Round additive points, for C and F. */
export const PART_DRAW_FS = `#version 300 es
precision highp float; in vec3 vCol; out vec4 o;
void main() { vec2 q = gl_PointCoord * 2.0 - 1.0; float r = dot(q, q); if (r > 1.0) discard; o = vec4(vCol * (1.0 - r), 1.0); }`;

/** F: particles following a 2D field of directions, advanced by transform feedback. */
export const FLOW_UPDATE = `#version 300 es
precision highp float;
layout(location = 0) in vec3 aPos;
out vec3 oPos;
uniform float uTime, uDt, uLevel, uOnset, uCentroid, uAspect;
uniform vec4 uBands[8];
float band(int i) { return uBands[i >> 2][i & 3]; }
float h(float n) { return fract(sin(n) * 43758.5453); }
float field(vec2 p, float t) {
  return sin(p.x * 1.3 + t * 0.07) * cos(p.y * 1.1 - t * 0.05)
       + 0.6 * sin((p.x + p.y) * 2.1 + t * 0.11)
       + 0.35 * cos(p.x * 3.7 - p.y * 2.9 + t * 0.17);
}
void main() {
  float id = float(gl_VertexID);
  float e = band(gl_VertexID % 32);
  vec2 p = aPos.xy;
  float age = aPos.z;
  float a = field(p * (1.0 + 0.8 * uCentroid), uTime) * 3.14159 * (1.0 + 0.5 * uLevel);
  p += vec2(cos(a), sin(a)) * (0.04 + 0.22 * uLevel + 0.3 * e) * uDt;
  age += uDt;
  bool out_ = abs(p.x) > uAspect + 0.05 || abs(p.y) > 1.05;
  if (out_ || h(id * 0.37 + floor(uTime * 4.0)) < 0.004 + 0.03 * uOnset) {
    p = vec2((h(id * 1.13 + uTime) * 2.0 - 1.0) * uAspect, h(id * 2.71 + uTime) * 2.0 - 1.0);
    age = 0.0;
  }
  oPos = vec3(p, age);
}`;

/** F: the flow particles drawn as points. */
export const FLOW_DRAW_VS = `#version 300 es
layout(location = 0) in vec3 aPos;
uniform float uHue, uHueAmt, uAspect, uDpr, uLevel;
uniform vec4 uBands[8];
out vec3 vCol;
float band(int i) { return uBands[i >> 2][i & 3]; }
vec3 hsv(float h, float s, float v) { vec3 k = clamp(abs(mod(h * 6.0 + vec3(0.0, 4.0, 2.0), 6.0) - 3.0) - 1.0, 0.0, 1.0); return v * mix(vec3(1.0), k, s); }
void main() {
  gl_Position = vec4(aPos.x / uAspect, aPos.y, 0.0, 1.0);
  gl_PointSize = uDpr * 1.3;
  float e = band(gl_VertexID % 32);
  float born = min(aPos.z * 3.0, 1.0);
  vCol = hsv(fract(uHue + float(gl_VertexID % 9) * 0.018 + aPos.y * 0.04), 0.3 + 0.45 * uHueAmt, (0.02 + 0.1 * e + 0.03 * uLevel) * born);
}`;

/** The last frame, a little darker: trails and phosphor. */
export const FADE_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D uTex; uniform float uKeep;
void main() { o = vec4(texture(uTex, uv).rgb * uKeep, 1.0); }`;

/** What is bright enough to bloom. */
export const BRIGHT_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D uTex; uniform float uThreshold;
void main() { vec3 c = texture(uTex, uv).rgb; float l = max(c.r, max(c.g, c.b)); o = vec4(c * smoothstep(uThreshold, uThreshold + 0.6, l), 1.0); }`;

/** One direction of a gaussian blur. */
export const BLUR_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o; uniform sampler2D uTex; uniform vec2 uStep;
void main() {
  vec3 c = texture(uTex, uv).rgb * 0.227;
  c += (texture(uTex, uv + uStep * 1.385).rgb + texture(uTex, uv - uStep * 1.385).rgb) * 0.316;
  c += (texture(uTex, uv + uStep * 3.231).rgb + texture(uTex, uv - uStep * 3.231).rgb) * 0.07;
  o = vec4(c, 1.0);
}`;

/** Scene plus bloom, tone mapped, with vignette, grain and the fade between scenes. */
export const FINAL_FS = `#version 300 es
precision highp float; in vec2 uv; out vec4 o;
uniform sampler2D uScene, uBloom1, uBloom2; uniform float uBloom, uTime, uExposure, uFade;
vec3 aces(vec3 x) { return clamp((x * (2.51 * x + 0.03)) / (x * (2.43 * x + 0.59) + 0.14), 0.0, 1.0); }
void main() {
  vec3 c = texture(uScene, uv).rgb + (texture(uBloom1, uv).rgb * 0.6 + texture(uBloom2, uv).rgb * 0.9) * uBloom;
  c = aces(c * uExposure);
  vec2 q = uv - 0.5;
  c *= 1.0 - dot(q, q) * 0.9;
  float n = fract(sin(dot(gl_FragCoord.xy + fract(uTime) * 91.0, vec2(12.9898, 78.233))) * 43758.5453);
  c += (n - 0.5) * 0.008;
  o = vec4(pow(c, vec3(1.0 / 2.2)) * uFade, 1.0);
}`;
