/**
 * The colour grading pass for filters and Adjust, on WebGL2. One small GL canvas is shared: each graded picture is
 * drawn into it and copied straight out by the caller. Without WebGL2, a CSS filter gives a rough stand-in.
 */
import { ADJUST_KEYS, type GradeParams } from '@clipora/core';

export interface Grade {
  filter: GradeParams | null;
  intensity: number;
  adjust: GradeParams;
}

const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = a_pos * 0.5 + 0.5;
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
struct G {
  float exposure; float brightness; float contrast; float saturation; float temperature; float tint;
  float highlights; float shadows; float fade; float vignette; float sharpen; float grain;
  vec3 shadowTint; vec3 highlightTint;
};
uniform sampler2D u_tex;
uniform vec2 u_texel;
uniform G u_f;
uniform G u_a;
uniform float u_intensity;
uniform float u_seed;
uniform vec2 u_res;
in vec2 v_uv;
out vec4 outColor;

float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }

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
  float k = g.contrast >= 0.0 ? 1.0 + g.contrast : 1.0 + g.contrast * 0.7;
  c = (c - 0.5) * k + 0.5;
  l = luma(c);
  c = mix(vec3(l), c, 1.0 + g.saturation);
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
  float sh = u_f.sharpen * u_intensity + u_a.sharpen;
  if (sh > 0.0) {
    vec3 n = texture(u_tex, v_uv + vec2(u_texel.x, 0.0)).rgb + texture(u_tex, v_uv - vec2(u_texel.x, 0.0)).rgb
      + texture(u_tex, v_uv + vec2(0.0, u_texel.y)).rgb + texture(u_tex, v_uv - vec2(0.0, u_texel.y)).rgb;
    c = clamp(c + (c - n * 0.25) * sh * 1.6, 0.0, 1.0);
  }
  if (u_intensity > 0.0) c = mix(c, grade(c, u_f, v_uv), u_intensity);
  c = grade(c, u_a, v_uv);
  outColor = vec4(c * src.a, src.a);
}`;

type GLCanvas = OffscreenCanvas | HTMLCanvasElement;
interface GLState {
  canvas: GLCanvas;
  gl: WebGL2RenderingContext;
  tex: WebGLTexture;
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
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, true);
    const loc: Record<string, WebGLUniformLocation | null> = {};
    for (const n of ['u_tex', 'u_texel', 'u_intensity', 'u_seed', 'u_res']) loc[n] = gl.getUniformLocation(prog, n);
    for (const g of ['u_f', 'u_a']) for (const k of FIELDS) loc[`${g}.${k}`] = gl.getUniformLocation(prog, `${g}.${k}`);
    gl.uniform1i(loc.u_tex!, 0);
    return { canvas, gl, tex, loc };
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
export function gradePicture(src: CanvasImageSource, srcW: number, srcH: number, outW: number, outH: number, g: Grade, seed: number): GLCanvas | null {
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
  gl.uniform1f(s.loc.u_intensity!, g.filter ? g.intensity : 0);
  gl.uniform1f(s.loc.u_seed!, (seed * 61.7) % 97);
  setParams(s, 'u_f', g.filter);
  setParams(s, 'u_a', g.adjust);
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
