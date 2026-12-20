/**
 * The colour grading pass for filters and Adjust, on WebGL2. One small GL canvas is shared: each graded picture is
 * drawn into it and copied straight out by the caller. Without WebGL2, a CSS filter gives a rough stand-in.
 */
import { ADJUST_KEYS, cbcr, hexToRgb, keyBands, type ClipChroma, type GradeLight, type GradeLut, type GradeParams } from '@clipora/core';
import type { MatteFrame } from './segment';

/** A clip's light, with the person matte (and the part of it the picture shows) when it should fall on the person. */
export type GradeLightIn = GradeLight & { mask?: { frame: MatteFrame; crop: [number, number, number, number] } | null };

export interface Grade {
  filter: GradeParams | null;
  intensity: number;
  adjust: GradeParams;
  /** HSL: hue, saturation and lightness for the eight colour bands, 24 numbers, or none. */
  hsl?: number[] | null;
  /** Colour curves as a 256-step RGBA table, or none. */
  curves?: Uint8Array | null;
  /** An imported 3D LUT and how strongly it shows, or none. */
  lut?: GradeLut | null;
  /** Relight: a light source on the picture, or none. */
  light?: GradeLightIn | null;
}

const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  // Pictures are uploaded top row first (ImageBitmaps ignore UNPACK_FLIP_Y), so v counts down from the top.
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
struct G {
  float exposure; float brightness; float contrast; float saturation; float temperature; float tint;
  float highlights; float shadows; float fade; float vignette; float sharpen; float grain;
  float vibrance; float whites; float blacks; float brilliance; float clarity;
  vec3 shadowTint; vec3 highlightTint;
};
uniform sampler2D u_tex;
uniform vec2 u_texel;
uniform G u_f;
uniform G u_a;
uniform float u_intensity;
uniform float u_seed;
uniform vec2 u_res;
// chroma key
uniform int u_keyOn;
uniform vec2 u_kc;
uniform float u_kl;
uniform vec4 u_kb;
uniform float u_keyLuma;
uniform float u_shadow;
uniform float u_spill;
uniform float u_keyBlur;
// HSL per colour band
uniform int u_hslOn;
uniform vec3 u_hsl[8];
// colour curves: a 256 x 1 table, red, green and blue after the luminance curve
uniform int u_curveOn;
uniform sampler2D u_curve;
// imported 3D LUT, mixed in by intensity; scale and offset sample the cell centres
uniform int u_lutOn;
uniform highp sampler3D u_lut;
uniform float u_lutMix;
uniform vec2 u_lutSo;
// relight: place (picture shares), colour, brightness, size, darkening of the rest; the person matte when it lights the person
uniform int u_lightOn;
uniform vec2 u_lightPos;
uniform vec3 u_lightColor;
uniform float u_lightStr;
uniform float u_lightSize;
uniform float u_ambient;
uniform int u_lightMaskOn;
uniform sampler2D u_lightMask;
uniform vec4 u_lightCrop;
in vec2 v_uv;
out vec4 outColor;

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }

vec2 cbcr(vec3 c) { return vec2(dot(c, vec3(-0.1146, -0.3854, 0.5)), dot(c, vec3(0.5, -0.4542, -0.0458))); }
float keep(vec3 c) {
  vec2 p = cbcr(c);
  float pl = length(p);
  float cs = pl > 1e-6 ? dot(p, u_kc) / (pl * u_kl) : 0.0;
  float byHue = smoothstep(u_kb.x, u_kb.x + u_kb.y, 1.0 - cs);
  float byStrength = 1.0 - smoothstep(u_kb.z, u_kb.z + u_kb.w, pl / u_kl);
  return max(byHue, byStrength);
}
vec3 despill(vec3 c) {
  vec2 p = cbcr(c);
  vec2 kd = u_kc / u_kl;
  float along = dot(p, kd);
  if (along <= 0.0) return c;
  float pl = length(p);
  float cs = pl > 1e-6 ? along / pl : 0.0;
  float near = 1.0 - smoothstep(u_kb.x, u_kb.x + u_kb.y + 0.35, 1.0 - cs);
  p -= kd * along * u_spill * near;
  float y = luma(c);
  float r = y + 1.5748 * p.y;
  float b = y + 1.8556 * p.x;
  return clamp(vec3(r, (y - 0.2126 * r - 0.0722 * b) / 0.7152, b), 0.0, 1.0);
}

// HSL bands: red, orange, yellow, green, cyan, blue, purple, magenta (the same sums as hslApply in core).
const float HC[9] = float[9](0.0, 30.0, 60.0, 120.0, 180.0, 240.0, 280.0, 320.0, 360.0);
vec3 toHsl(vec3 c) {
  float mx = max(c.r, max(c.g, c.b));
  float mn = min(c.r, min(c.g, c.b));
  float l = (mx + mn) * 0.5;
  float d = mx - mn;
  if (d < 1e-6) return vec3(0.0, 0.0, l);
  float s = min(1.0, d / (1.0 - abs(2.0 * l - 1.0) + 1e-6));
  float h;
  if (mx == c.r) h = mod((c.g - c.b) / d, 6.0);
  else if (mx == c.g) h = (c.b - c.r) / d + 2.0;
  else h = (c.r - c.g) / d + 4.0;
  return vec3(mod(h * 60.0 + 360.0, 360.0), s, l);
}
vec3 fromHsl(vec3 x) {
  float c = (1.0 - abs(2.0 * x.z - 1.0)) * x.y;
  float hp = mod(mod(x.x, 360.0) + 360.0, 360.0) / 60.0;
  float q = c * (1.0 - abs(mod(hp, 2.0) - 1.0));
  vec3 r;
  if (hp < 1.0) r = vec3(c, q, 0.0);
  else if (hp < 2.0) r = vec3(q, c, 0.0);
  else if (hp < 3.0) r = vec3(0.0, c, q);
  else if (hp < 4.0) r = vec3(0.0, q, c);
  else if (hp < 5.0) r = vec3(q, 0.0, c);
  else r = vec3(c, 0.0, q);
  return r + (x.z - c * 0.5);
}
vec3 hslBands(vec3 c) {
  vec3 x = toHsl(c);
  float k = smoothstep(0.03, 0.2, x.y) * smoothstep(0.0, 0.06, x.z) * (1.0 - smoothstep(0.94, 1.0, x.z));
  if (k <= 0.0) return c;
  vec3 d = vec3(0.0);
  for (int i = 0; i < 8; i++) {
    if (x.x >= HC[i] && x.x < HC[i + 1]) {
      float t = (x.x - HC[i]) / (HC[i + 1] - HC[i]);
      t = t * t * (3.0 - 2.0 * t);
      d = u_hsl[i] * (1.0 - t) + u_hsl[(i + 1) % 8] * t;
    }
  }
  d *= k;
  float l2 = d.z >= 0.0 ? x.z + (1.0 - x.z) * d.z * 0.5 : x.z * (1.0 + d.z * 0.5);
  return clamp(fromHsl(vec3(x.x + d.x * 40.0, clamp(x.y * (1.0 + d.y), 0.0, 1.0), clamp(l2, 0.0, 1.0))), 0.0, 1.0);
}

vec3 grade(vec3 c, G g, vec2 uv) {
  c *= exp2(g.exposure * 1.5);
  c += g.brightness * 0.22;
  c.r += g.temperature * 0.1;
  c.b -= g.temperature * 0.1;
  c.g -= g.tint * 0.08;
  c.rb += g.tint * 0.03;
  float l = luma(c);
  c += g.highlights * 0.22 * smoothstep(0.45, 1.0, l);
  c += g.shadows * 0.22 * (1.0 - smoothstep(0.0, 0.55, l));
  // Whites, blacks and brilliance: the same sums as toneExtras in the core package.
  l = clamp(luma(c), 0.0, 1.0);
  c += c * g.whites * 0.35 * smoothstep(0.55, 1.0, l);
  c += g.blacks * 0.12 * (1.0 - smoothstep(0.0, 0.3, l));
  l = clamp(luma(c), 0.0, 1.0);
  c += g.brilliance * (0.6 * l * (1.0 - l) * (1.0 - l) - 0.18 * smoothstep(0.7, 1.0, l) * l);
  float k = g.contrast >= 0.0 ? 1.0 + g.contrast : 1.0 + g.contrast * 0.7;
  c = (c - 0.5) * k + 0.5;
  l = luma(c);
  c = mix(vec3(l), c, 1.0 + g.saturation);
  if (g.vibrance != 0.0) {
    l = luma(c);
    float sat = max(c.r, max(c.g, c.b)) - min(c.r, min(c.g, c.b));
    c = mix(vec3(l), c, 1.0 + g.vibrance * (1.0 - min(1.0, sat * 1.5)));
  }
  l = clamp(luma(c), 0.0, 1.0);
  c += g.shadowTint * (1.0 - smoothstep(0.0, 0.6, l)) + g.highlightTint * smoothstep(0.4, 1.0, l);
  c = c * (1.0 - 0.2 * g.fade) + 0.13 * g.fade;
  float d = length((uv - 0.5) * vec2(1.0, u_res.y / u_res.x) * 2.0) / length(vec2(1.0, u_res.y / u_res.x));
  float v = smoothstep(0.3, 1.1, d);
  if (g.vignette >= 0.0) c *= 1.0 - g.vignette * v * 0.85;
  else c = mix(c, vec3(1.0), -g.vignette * v * 0.7);
  if (g.grain > 0.0) c += (hash(uv * u_res + u_seed) - 0.5) * g.grain * 0.2;
  return clamp(c, 0.0, 1.0);
}

void main() {
  vec4 src = texture(u_tex, v_uv);
  vec3 c = src.rgb;
  float ka = 1.0;
  float shade = 0.0;
  if (u_keyOn == 1) {
    ka = keep(c);
    if (u_keyBlur > 0.0) {
      // Average the cut over a 5 x 5 grid and only ever take away, so the edge softens inward and no key colour
      // creeps back out.
      // The grid is shifted by a different fraction at each pixel so its steps become a smooth ramp.
      vec2 o = u_keyBlur / u_res * 0.5;
      vec2 jit = vec2(hash(gl_FragCoord.xy), hash(gl_FragCoord.yx + 7.31)) - 0.5;
      float sum = 0.0;
      for (int j = -2; j <= 2; j++)
        for (int i = -2; i <= 2; i++) sum += keep(texture(u_tex, v_uv + (vec2(float(i), float(j)) + jit) * o).rgb);
      ka = clamp(min(ka, sum / 25.0 * 1.08), 0.0, 1.0);
    }
    float dark = clamp(1.0 - luma(c) / max(u_keyLuma, 0.05), 0.0, 1.0);
    shade = u_shadow * clamp((dark - 0.06) / 0.94, 0.0, 1.0) * (1.0 - ka);
    if (u_spill > 0.0) c = despill(c);
  }
  // Clarity: contrast in the middle tones at the scale of shapes and edges, from a wide blur around the pixel.
  float cl = u_f.clarity * u_intensity + u_a.clarity;
  if (cl != 0.0) {
    vec2 r = vec2(max(3.0 * u_texel.x, 0.008), max(3.0 * u_texel.y, 0.008 * u_texel.y / u_texel.x));
    vec3 b = vec3(0.0);
    for (int i = 0; i < 12; i++) {
      float a = float(i) * 0.5235988;
      vec2 o = vec2(cos(a), sin(a));
      b += texture(u_tex, v_uv + o * r).rgb + texture(u_tex, v_uv + o * r * 0.5).rgb;
    }
    b /= 24.0;
    float lm = clamp(luma(c), 0.0, 1.0);
    float mid = 4.0 * lm * (1.0 - lm);
    c = clamp(c + (c - b) * cl * 1.5 * mid, 0.0, 1.0);
  }
  float sh = u_f.sharpen * u_intensity + u_a.sharpen;
  if (sh > 0.0) {
    vec3 n = texture(u_tex, v_uv + vec2(u_texel.x, 0.0)).rgb + texture(u_tex, v_uv - vec2(u_texel.x, 0.0)).rgb
      + texture(u_tex, v_uv + vec2(0.0, u_texel.y)).rgb + texture(u_tex, v_uv - vec2(0.0, u_texel.y)).rgb;
    c = clamp(c + (c - n * 0.25) * sh * 1.6, 0.0, 1.0);
  }
  if (u_intensity > 0.0) c = mix(c, grade(c, u_f, v_uv), u_intensity);
  if (u_hslOn == 1) c = hslBands(c);
  c = grade(c, u_a, v_uv);
  if (u_lightOn == 1) {
    // The same sum as lightPixel in the core package, so tests can check it.
    vec2 dd = (v_uv - u_lightPos) * vec2(u_res.x / u_res.y, 1.0);
    float fall = exp(-dot(dd, dd) / (u_lightSize * u_lightSize));
    float reach = fall;
    if (u_lightMaskOn == 1) reach *= 0.3 + 0.7 * texture(u_lightMask, u_lightCrop.xy + v_uv * u_lightCrop.zw).r;
    vec3 L = u_lightColor * u_lightStr;
    c *= 1.0 - u_ambient * (1.0 - reach) * 0.75;
    c = clamp(c + c * L * reach * 1.4 + L * reach * 0.06, 0.0, 1.0);
  }
  if (u_lutOn == 1) {
    vec3 l = texture(u_lut, clamp(c, 0.0, 1.0) * u_lutSo.x + u_lutSo.y).rgb;
    c = mix(c, l, u_lutMix);
  }
  if (u_curveOn == 1) {
    vec3 q = (clamp(c, 0.0, 1.0) * 255.0 + 0.5) / 256.0;
    c = vec3(texture(u_curve, vec2(q.r, 0.5)).r, texture(u_curve, vec2(q.g, 0.5)).g, texture(u_curve, vec2(q.b, 0.5)).b);
  }
  float a = src.a * ka;
  outColor = vec4(c * a, a + src.a * shade);
}`;

type GLCanvas = OffscreenCanvas | HTMLCanvasElement;
interface GLState {
  canvas: GLCanvas;
  gl: WebGL2RenderingContext;
  tex: WebGLTexture;
  curveTex: WebGLTexture;
  lutTex: WebGLTexture;
  /** Which table is in lutTex now, so a table goes up to the GPU once, not every frame. */
  lutKey: string;
  maskTex: WebGLTexture;
  /** The matte now in maskTex, so the same frame isn't uploaded again. */
  maskData: Uint8Array | null;
  loc: Record<string, WebGLUniformLocation | null>;
}

let state: GLState | null | undefined;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('grade shader: ' + gl.getShaderInfoLog(s));
  return s;
}

const FIELDS = [...ADJUST_KEYS, 'shadowTint', 'highlightTint'] as const;

function init(): GLState | null {
  try {
    const canvas: GLCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(2, 2) : document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false }) as WebGL2RenderingContext | null;
    if (!gl) return null;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.bindAttribLocation(prog, 0, 'a_pos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('grade program: ' + gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture()!;
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    const loc: Record<string, WebGLUniformLocation | null> = {};
    for (const n of ['u_tex', 'u_texel', 'u_intensity', 'u_seed', 'u_res', 'u_keyOn', 'u_kc', 'u_kl', 'u_kb', 'u_keyLuma', 'u_shadow', 'u_spill', 'u_keyBlur', 'u_hslOn', 'u_hsl', 'u_curveOn', 'u_curve', 'u_lutOn', 'u_lut', 'u_lutMix', 'u_lutSo', 'u_lightOn', 'u_lightPos', 'u_lightColor', 'u_lightStr', 'u_lightSize', 'u_ambient', 'u_lightMaskOn', 'u_lightMask', 'u_lightCrop']) loc[n] = gl.getUniformLocation(prog, n);
    for (const g of ['u_f', 'u_a']) for (const k of FIELDS) loc[`${g}.${k}`] = gl.getUniformLocation(prog, `${g}.${k}`);
    gl.uniform1i(loc.u_tex!, 0);
    const curveTex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, curveTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 256, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.uniform1i(loc.u_curve!, 1);
    const lutTex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE2);
    gl.bindTexture(gl.TEXTURE_3D, lutTex);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    for (const w of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R]) gl.texParameteri(gl.TEXTURE_3D, w, gl.CLAMP_TO_EDGE);
    gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, 2, 2, 2, 0, gl.RGB, gl.UNSIGNED_BYTE, null);
    gl.uniform1i(loc.u_lut!, 2);
    const maskTex = gl.createTexture()!;
    gl.activeTexture(gl.TEXTURE3);
    gl.bindTexture(gl.TEXTURE_2D, maskTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, 1, 1, 0, gl.RED, gl.UNSIGNED_BYTE, new Uint8Array([255]));
    gl.uniform1i(loc.u_lightMask!, 3);
    gl.activeTexture(gl.TEXTURE0);
    return { canvas, gl, tex, curveTex, lutTex, lutKey: '', maskTex, maskData: null, loc };
  } catch (e) {
    console.warn('Colour grading falls back to CSS filters:', e);
    return null;
  }
}

function setParams(s: GLState, prefix: string, g: GradeParams | null) {
  const { gl, loc } = s;
  for (const k of ADJUST_KEYS) gl.uniform1f(loc[`${prefix}.${k}`]!, g ? g[k] : 0);
  gl.uniform3fv(loc[`${prefix}.shadowTint`]!, g ? g.shadowTint : [0, 0, 0]);
  gl.uniform3fv(loc[`${prefix}.highlightTint`]!, g ? g.highlightTint : [0, 0, 0]);
}

function setKey(s: GLState, k: ClipChroma | null, outW: number) {
  const { gl, loc } = s;
  const rgb = k ? hexToRgb(k.color) : ([0, 0, 0] as [number, number, number]);
  const [kb, kr] = cbcr(rgb);
  const kl = Math.hypot(kb, kr);
  const on = !!k && kl >= 0.05;
  gl.uniform1i(loc.u_keyOn!, on ? 1 : 0);
  if (!on || !k) return;
  const b = keyBands(k);
  gl.uniform2f(loc.u_kc!, kb, kr);
  gl.uniform1f(loc.u_kl!, kl);
  gl.uniform4f(loc.u_kb!, b.angle, b.angleSoft, b.minStrength, b.strengthSoft);
  gl.uniform1f(loc.u_keyLuma!, 0.2126 * rgb[0] + 0.7152 * rgb[1] + 0.0722 * rgb[2]);
  gl.uniform1f(loc.u_shadow!, k.shadow);
  gl.uniform1f(loc.u_spill!, k.spill);
  // The edge is softened over a few output pixels, scaled to the picture's size.
  gl.uniform1f(loc.u_keyBlur!, k.feather > 0 ? k.feather * Math.max(1, outW / 360) * 4 : 0);
}

/** True when the GPU pass is available here. */
export function gradingOnGpu(): boolean {
  if (state === undefined) state = init();
  return !!state;
}

const MAX_SIDE = 2048;

/**
 * Grades a picture into the shared GL canvas at about outW x outH and returns that canvas, to be drawn at once.
 * Returns null when WebGL2 isn't available or the picture can't be read.
 */
export function gradePicture(
  src: CanvasImageSource,
  srcW: number,
  srcH: number,
  outW: number,
  outH: number,
  g: Grade | null,
  seed: number,
  key: ClipChroma | null = null,
): GLCanvas | null {
  if (state === undefined) state = init();
  if (!state || !srcW || !srcH) return null;
  const s = state;
  const { gl } = s;
  // No larger than the source, and no larger than a sensible texture.
  const f = Math.min(1, srcW / Math.max(1, outW), srcH / Math.max(1, outH));
  let w = Math.max(1, Math.round(outW * f));
  let h = Math.max(1, Math.round(outH * f));
  const cap = Math.min(1, MAX_SIDE / Math.max(w, h));
  w = Math.max(1, Math.round(w * cap));
  h = Math.max(1, Math.round(h * cap));
  if (s.canvas.width !== w) s.canvas.width = w;
  if (s.canvas.height !== h) s.canvas.height = h;
  try {
    gl.bindTexture(gl.TEXTURE_2D, s.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource);
  } catch {
    return null;
  }
  gl.viewport(0, 0, w, h);
  gl.uniform2f(s.loc.u_texel!, 1 / srcW, 1 / srcH);
  gl.uniform2f(s.loc.u_res!, w, h);
  gl.uniform1f(s.loc.u_intensity!, g?.filter ? g.intensity : 0);
  gl.uniform1f(s.loc.u_seed!, (seed * 61.7) % 97);
  setParams(s, 'u_f', g?.filter ?? null);
  setParams(s, 'u_a', g?.adjust ?? null);
  setKey(s, key, w);
  const hsl = g?.hsl;
  gl.uniform1i(s.loc.u_hslOn!, hsl ? 1 : 0);
  if (hsl) gl.uniform3fv(s.loc.u_hsl!, new Float32Array(hsl));
  const curves = g?.curves;
  gl.uniform1i(s.loc.u_curveOn!, curves ? 1 : 0);
  if (curves) {
    gl.activeTexture(gl.TEXTURE1);
    gl.bindTexture(gl.TEXTURE_2D, s.curveTex);
    gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
    gl.texSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 256, 1, gl.RGBA, gl.UNSIGNED_BYTE, curves);
    gl.activeTexture(gl.TEXTURE0);
  }
  const lut = g?.lut;
  gl.uniform1i(s.loc.u_lutOn!, lut ? 1 : 0);
  if (lut) {
    if (s.lutKey !== lut.key) {
      gl.activeTexture(gl.TEXTURE2);
      gl.bindTexture(gl.TEXTURE_3D, s.lutTex);
      gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
      gl.texImage3D(gl.TEXTURE_3D, 0, gl.RGB8, lut.size, lut.size, lut.size, 0, gl.RGB, gl.UNSIGNED_BYTE, lut.data);
      gl.activeTexture(gl.TEXTURE0);
      s.lutKey = lut.key;
    }
    gl.uniform1f(s.loc.u_lutMix!, lut.intensity);
    gl.uniform2f(s.loc.u_lutSo!, (lut.size - 1) / lut.size, 0.5 / lut.size);
  }
  const light = g?.light;
  gl.uniform1i(s.loc.u_lightOn!, light ? 1 : 0);
  if (light) {
    gl.uniform2f(s.loc.u_lightPos!, light.x, light.y);
    gl.uniform3f(s.loc.u_lightColor!, light.color[0], light.color[1], light.color[2]);
    gl.uniform1f(s.loc.u_lightStr!, light.strength);
    gl.uniform1f(s.loc.u_lightSize!, light.size);
    gl.uniform1f(s.loc.u_ambient!, light.ambient);
    const m = light.person ? light.mask : null;
    gl.uniform1i(s.loc.u_lightMaskOn!, m ? 1 : 0);
    if (m) {
      if (s.maskData !== m.frame.data) {
        gl.activeTexture(gl.TEXTURE3);
        gl.bindTexture(gl.TEXTURE_2D, s.maskTex);
        gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.R8, m.frame.w, m.frame.h, 0, gl.RED, gl.UNSIGNED_BYTE, m.frame.data);
        gl.activeTexture(gl.TEXTURE0);
        s.maskData = m.frame.data;
      }
      gl.uniform4f(s.loc.u_lightCrop!, m.crop[0], m.crop[1], m.crop[2], m.crop[3]);
    }
  }
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return s.canvas;
}

/** A rough CSS stand-in for the pass, used only without WebGL2. */
export function cssGrade(g: Grade): string {
  const mix = (k: keyof GradeParams & string) => {
    const a = g.adjust[k as never] as unknown as number;
    const b = g.filter ? ((g.filter[k as never] as unknown as number) ?? 0) * g.intensity : 0;
    return a + b;
  };
  const parts = [
    `brightness(${(Math.pow(2, mix('exposure') * 1.5) * (1 + mix('brightness') * 0.3)).toFixed(3)})`,
    `contrast(${(1 + mix('contrast')).toFixed(3)})`,
    `saturate(${Math.max(0, 1 + mix('saturation')).toFixed(3)})`,
  ];
  const warm = mix('temperature');
  if (warm > 0) parts.push(`sepia(${Math.min(1, warm * 0.5).toFixed(3)})`);
  return parts.join(' ');
}
