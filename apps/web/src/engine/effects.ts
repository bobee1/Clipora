/**
 * Video effects: one WebGL2 program that runs a full-frame pass over a finished frame. The effect is picked by its
 * index in the core EFFECTS list, so the order of the cases below must follow that list.
 */
import { EFFECTS } from '@clipora/core';

const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() { v_uv = a_pos * 0.5 + 0.5; gl_Position = vec4(a_pos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_res;
uniform int u_effect;
uniform float u_i;
uniform float u_speed;
uniform float u_time;
/** Where block grids start (pixelate), in texture coordinates, so an area's blocks line up with its box. */
uniform vec2 u_origin;
in vec2 v_uv;
out vec4 outColor;

#define PI 3.14159265
float luma(vec3 c) { return dot(c, vec3(0.2126, 0.7152, 0.0722)); }
float hash(vec2 p) { p = fract(p * vec2(443.897, 441.423)); p += dot(p, p.yx + 19.19); return fract((p.x + p.y) * p.x); }
float hash1(float x) { return fract(sin(x * 127.1) * 43758.5453); }
float noise(float x) { float i = floor(x); float f = fract(x); return mix(hash1(i), hash1(i + 1.0), f * f * (3.0 - 2.0 * f)); }
vec3 tex(vec2 uv) { return texture(u_tex, clamp(uv, 0.0, 1.0)).rgb; }
vec2 aspect() { return vec2(u_res.x / u_res.y, 1.0); }

vec3 blurAt(vec2 uv, float r) {
  vec3 acc = vec3(0.0); float w = 0.0;
  for (int i = 0; i < 24; i++) {
    float a = float(i) * 2.39996;
    float d = sqrt(float(i) + 0.5) / sqrt(24.0);
    vec2 o = vec2(cos(a), sin(a)) * d * r / aspect();
    acc += tex(uv + o); w += 1.0;
  }
  return acc / w;
}

vec2 zoomAbout(vec2 uv, float z) { return (uv - 0.5) / z + 0.5; }

void main() {
  vec2 uv = v_uv;
  float I = u_i;
  float T = u_time * mix(0.35, 3.0, u_speed);
  vec3 base = tex(uv);
  vec3 c = base;
  switch (u_effect) {
    case 0: // blur
      c = blurAt(uv, I * 0.05);
      break;
    case 1: // invert
      c = mix(base, 1.0 - base, I);
      break;
    case 2: { // mono flash
      float on = step(0.5, fract(T * 1.2));
      c = mix(base, vec3(luma(base)), on * I);
      break; }
    case 3: { // strobe
      float f = pow(max(0.0, 1.0 - fract(T * 2.0) * 3.0), 2.0);
      c = mix(base, vec3(1.0), f * I);
      break; }
    case 4: { // cinema bars
      float h = I * 0.16;
      c = (uv.y < h || uv.y > 1.0 - h) ? vec3(0.0) : base;
      break; }
    case 5: { // vignette pulse
      float p = 0.5 + 0.5 * sin(T * 4.0);
      float d = length((uv - 0.5) * vec2(1.0, 0.8)) * 1.6;
      c = base * (1.0 - smoothstep(0.35 - 0.15 * p, 1.1, d) * I);
      break; }
    case 6: { // shake
      vec2 o = (vec2(noise(T * 18.0), noise(T * 18.0 + 40.0)) - 0.5) * 0.06 * I;
      c = tex(zoomAbout(uv, 1.0 + 0.06 * I) + o);
      break; }
    case 7: { // zoom pulse
      float p = pow(abs(sin(T * 3.0)), 3.0);
      c = tex(zoomAbout(uv, 1.0 + 0.18 * I * p));
      break; }
    case 8: { // heartbeat
      float ph = fract(T * 1.1);
      float b = exp(-pow((ph - 0.1) * 18.0, 2.0)) + 0.7 * exp(-pow((ph - 0.32) * 18.0, 2.0));
      c = tex(zoomAbout(uv, 1.0 + 0.12 * I * b));
      c = mix(c, c * vec3(1.15, 0.85, 0.85), b * I * 0.6);
      break; }
    case 9: { // motion blur
      vec3 acc = vec3(0.0);
      for (int i = 0; i < 16; i++) acc += tex(uv + vec2((float(i) / 15.0 - 0.5) * 0.06 * I, 0.0));
      c = acc / 16.0;
      break; }
    case 10: { // wave
      vec2 o = vec2(sin(uv.y * 18.0 + T * 4.0), cos(uv.x * 14.0 + T * 3.0)) * 0.012 * I;
      c = tex(uv + o);
      break; }
    case 11: { // glitch
      float step_t = floor(T * 10.0);
      float band = floor(uv.y * 18.0);
      float r = hash(vec2(band, step_t));
      float on = step(1.0 - 0.45 * I, r);
      float shift = (hash(vec2(band + 7.0, step_t)) - 0.5) * 0.12 * I * on;
      vec2 u2 = uv + vec2(shift, 0.0);
      float s = 0.012 * I * (0.4 + on);
      c = vec3(tex(u2 + vec2(s, 0.0)).r, tex(u2).g, tex(u2 - vec2(s, 0.0)).b);
      c = mix(c, vec3(hash(uv * u_res + step_t)), on * 0.12 * I);
      break; }
    case 12: { // fisheye
      vec2 p = (uv - 0.5) * aspect();
      float r = length(p);
      float k = 1.0 + I * 1.2 * r * r;
      c = tex(p / k / aspect() * (1.0 + I * 0.25) + 0.5);
      break; }
    case 13: { // swirl
      vec2 p = (uv - 0.5) * aspect();
      float r = length(p);
      float a = I * 4.0 * (1.0 - smoothstep(0.0, 0.7, r)) * sin(T * 1.5);
      p = mat2(cos(a), -sin(a), sin(a), cos(a)) * p;
      c = tex(p / aspect() + 0.5);
      break; }
    case 14: { // rgb split
      float s = 0.014 * I * (0.6 + 0.4 * sin(T * 5.0));
      c = vec3(tex(uv + vec2(s, 0.0)).r, base.g, tex(uv - vec2(s, 0.0)).b);
      break; }
    case 15: { // pixelate: blocks up to a tenth of the frame height, so it looks the same at any size;
      // each block is the average of 16 points across it, so small bright details melt into the block
      // instead of showing as a whole block of their colour, and blocks don't flicker as things move
      float px = max(1.0, I * I * u_res.y / 10.0);
      vec2 cell = px / u_res;
      vec2 c0 = floor((uv - u_origin) / cell) * cell + u_origin;
      vec3 sum = vec3(0.0);
      for (int i = 0; i < 4; i++) for (int j = 0; j < 4; j++) sum += tex(c0 + (vec2(float(i), float(j)) + 0.5) * 0.25 * cell);
      c = sum / 16.0;
      break; }
    case 16: { // kaleidoscope: six mirrored wedges, turning slowly; strength zooms in
      vec2 p = (uv - 0.5) * aspect();
      float a = atan(p.y, p.x) + T * 0.3;
      float r = length(p) * (1.3 - 0.6 * I);
      float seg = 2.0 * PI / 6.0;
      a = mod(a, seg);
      a = abs(a - seg / 2.0);
      vec2 q = vec2(cos(a), sin(a)) * r;
      c = tex(q / aspect() + vec2(0.5, 0.42));
      break; }
    case 17: { // vhs
      float line = floor(uv.y * u_res.y / 2.0);
      float wob = (noise(uv.y * 40.0 + T * 30.0) - 0.5) * 0.006 * I;
      float band = smoothstep(0.03, 0.0, abs(uv.y - fract(T * 0.25)));
      vec2 u2 = uv + vec2(wob + band * 0.03 * I, 0.0);
      float s = 0.006 * I;
      c = vec3(tex(u2 + vec2(s, 0.0)).r, tex(u2).g, tex(u2 - vec2(s, 0.0)).b);
      c *= 1.0 - 0.18 * I * step(0.5, fract(line * 0.5));
      c += (hash(uv * u_res + floor(T * 24.0)) - 0.5) * 0.15 * I;
      c = mix(c, c * vec3(1.05, 0.95, 1.1), I);
      break; }
    case 18: { // old film
      float fl = 1.0 + (noise(T * 20.0) - 0.5) * 0.25 * I;
      vec3 sep = vec3(luma(base)) * vec3(1.07, 0.95, 0.78);
      c = mix(base, sep, I) * fl;
      float x = hash1(floor(T * 8.0));
      c -= smoothstep(0.0015, 0.0, abs(uv.x - x)) * 0.5 * I * step(0.4, hash1(floor(T * 8.0) + 3.0));
      float dust = step(0.9985, hash(floor(uv * u_res / 3.0) + floor(T * 12.0)));
      c = mix(c, vec3(0.05), dust * I);
      float d = length(uv - 0.5) * 1.4;
      c *= 1.0 - smoothstep(0.5, 1.2, d) * 0.6 * I;
      break; }
    case 19: { // crt
      vec2 p = uv * 2.0 - 1.0;
      p *= 1.0 + I * 0.12 * dot(p.yx, p.yx);
      vec2 u2 = p * 0.5 + 0.5;
      c = tex(u2);
      c *= 0.85 + 0.15 * sin(u2.y * u_res.y * PI * 0.5);
      c *= 1.0 - 0.25 * I * (1.0 - smoothstep(0.0, 0.2, min(min(u2.x, 1.0 - u2.x), min(u2.y, 1.0 - u2.y)) * 5.0));
      if (u2.x < 0.0 || u2.x > 1.0 || u2.y < 0.0 || u2.y > 1.0) c = vec3(0.0);
      c = mix(base, c, I);
      break; }
    case 20: { // halftone
      float cellPx = mix(4.0, 14.0, I);
      vec2 cell = cellPx / u_res;
      vec2 ctr = (floor(uv / cell) + 0.5) * cell;
      vec3 col = tex(ctr);
      float r = sqrt(1.0 - luma(col)) * 0.7;
      float d = length((uv - ctr) / cell);
      vec3 dot_c = mix(vec3(1.0), col * 0.6, smoothstep(r + 0.05, r - 0.05, d));
      c = mix(base, dot_c, I);
      break; }
    case 21: { // sketch
      vec2 px = 1.0 / u_res;
      float tl = luma(tex(uv + px * vec2(-1, 1))), t = luma(tex(uv + px * vec2(0, 1))), tr = luma(tex(uv + px * vec2(1, 1)));
      float l = luma(tex(uv + px * vec2(-1, 0))), r = luma(tex(uv + px * vec2(1, 0)));
      float bl = luma(tex(uv + px * vec2(-1, -1))), b = luma(tex(uv + px * vec2(0, -1))), br = luma(tex(uv + px * vec2(1, -1)));
      float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
      float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
      float e = clamp(length(vec2(gx, gy)) * 2.5, 0.0, 1.0);
      c = mix(base, vec3(1.0 - e) * vec3(0.98, 0.97, 0.94), I);
      break; }
    case 22: { // light leak
      vec2 a = vec2(0.15 + 0.2 * sin(T * 0.7), 0.8 + 0.1 * cos(T * 0.5));
      vec2 b2 = vec2(0.9 + 0.1 * cos(T * 0.6), 0.2 + 0.2 * sin(T * 0.8));
      vec3 leak = vec3(1.0, 0.45, 0.15) * smoothstep(0.7, 0.0, distance(uv * aspect(), a * aspect()))
                + vec3(1.0, 0.2, 0.45) * smoothstep(0.6, 0.0, distance(uv * aspect(), b2 * aspect()));
      c = base + leak * 0.75 * I * (0.75 + 0.25 * sin(T * 2.0));
      break; }
    case 23: { // dreamy glow: blurred highlights screened over the picture
      vec3 bl = blurAt(uv, 0.035);
      vec3 hl = bl * smoothstep(0.45, 0.95, luma(bl));
      c = 1.0 - (1.0 - base) * (1.0 - hl * 0.75 * I);
      c = mix(c, mix(c, bl, 0.25), I);
      break; }
    case 24: { // sun flare
      vec2 src = vec2(0.75 + 0.05 * sin(T * 0.6), 0.8);
      vec2 p = (uv - src) * aspect();
      float glow = 0.05 / (length(p) + 0.05);
      vec2 dir = (vec2(0.5) - src);
      float ghosts = 0.0;
      for (int i = 1; i <= 4; i++) {
        vec2 g = src + dir * float(i) * 0.5;
        ghosts += smoothstep(0.06, 0.0, length((uv - g) * aspect())) * 0.25;
      }
      c = base + vec3(1.0, 0.85, 0.6) * (glow * 0.9 + ghosts) * I;
      break; }
    case 25: { // mirror
      vec2 u2 = vec2(uv.x < 0.5 ? uv.x : 1.0 - uv.x, uv.y);
      c = mix(base, tex(u2), I > 0.0 ? 1.0 : 0.0);
      break; }
    case 26: { // three panels
      vec2 u2 = vec2(fract(uv.x * 3.0) / 3.0 + 1.0 / 3.0, uv.y);
      c = tex(u2);
      c *= 1.0 - smoothstep(0.004, 0.0, min(fract(uv.x * 3.0), 1.0 - fract(uv.x * 3.0)) / 3.0) * I;
      break; }
    case 27: { // four panels
      c = tex(fract(uv * 2.0));
      vec2 e = min(fract(uv * 2.0), 1.0 - fract(uv * 2.0));
      c *= 1.0 - smoothstep(0.008, 0.0, min(e.x, e.y)) * I;
      break; }
    case 28: { // snow
      vec3 acc = vec3(0.0);
      for (int L = 0; L < 3; L++) {
        float fl = float(L);
        float scale = 18.0 + fl * 14.0;
        vec2 p = uv * aspect() * scale;
        p.y += T * (1.5 + fl) ;
        p.x += sin(T * 0.8 + fl) * 0.8;
        vec2 cell = floor(p);
        vec2 f = fract(p) - 0.5;
        float h = hash(cell + fl * 13.0);
        vec2 o = vec2(hash(cell + 3.1) - 0.5, hash(cell + 7.7) - 0.5) * 0.6;
        float s = smoothstep(0.12 - fl * 0.02, 0.0, length(f - o)) * step(0.55 - 0.35 * I, h);
        acc += vec3(s) * (1.0 - fl * 0.25);
      }
      c = base + acc * I;
      break; }
    case 29: { // rain: thin slanted streaks in three depths, falling at their own speeds
      vec3 acc = vec3(0.0);
      for (int L = 0; L < 3; L++) {
        float fl = float(L);
        float cols = 70.0 + fl * 50.0;
        vec2 q = uv;
        q.x += q.y * 0.12;
        float col = floor(q.x * cols);
        float h = hash1(col * 1.37 + fl * 91.0);
        float on = step(1.0 - (0.25 + 0.45 * I), hash1(col * 7.13 + fl * 13.0));
        float len = 0.08 + 0.08 * h;
        float head = fract(h * 7.0 - T * (0.9 + h * 0.6 + fl * 0.3));
        float y = uv.y - head;
        y = y < 0.0 ? y + 1.0 : y;
        float streak = smoothstep(len, 0.0, y) * smoothstep(0.5, 0.0, abs(fract(q.x * cols) - 0.5) * 2.0 - 0.5 + 0.5);
        streak *= smoothstep(0.45, 0.0, abs(fract(q.x * cols) - 0.5));
        acc += vec3(streak * on * (0.6 - fl * 0.15));
      }
      c = base * (1.0 - 0.18 * I) + vec3(0.78, 0.84, 0.92) * acc * (0.5 + 0.5 * I);
      break; }
    case 30: { // sparkle
      vec2 p = uv * aspect() * 14.0;
      vec2 cell = floor(p);
      vec2 f = fract(p) - 0.5;
      float h = hash(cell);
      float tw = pow(max(0.0, sin(T * 3.0 + h * 40.0)), 8.0) * step(1.0 - 0.5 * I, hash(cell + 9.0));
      float star = (smoothstep(0.04, 0.0, abs(f.x)) * smoothstep(0.35, 0.0, abs(f.y)) + smoothstep(0.04, 0.0, abs(f.y)) * smoothstep(0.35, 0.0, abs(f.x)) + smoothstep(0.12, 0.0, length(f)));
      c = base + vec3(1.0, 0.95, 0.8) * star * tw * (0.6 + 0.6 * I);
      break; }
  }
  outColor = vec4(clamp(c, 0.0, 1.0), 1.0);
}`;

/** The order the shader expects. Checked once, so a new effect added in core without a case is noticed. */
export const SHADER_EFFECTS = [
  'blur', 'invert', 'mono-flash', 'strobe', 'letterbox', 'vignette-pulse', 'shake', 'zoom-pulse', 'heartbeat', 'motion-blur',
  'wave', 'glitch', 'fisheye', 'swirl', 'rgb-split', 'pixelate', 'kaleidoscope', 'vhs', 'old-film', 'crt', 'halftone', 'sketch',
  'light-leak', 'glow', 'flare', 'mirror', 'split-3', 'split-4', 'snow', 'rain', 'sparkle',
];
if (SHADER_EFFECTS.join() !== EFFECTS.map((e) => e.id).join()) console.error('Effect shader cases are out of step with the effect list');

type GLCanvas = OffscreenCanvas | HTMLCanvasElement;
interface State {
  canvas: GLCanvas;
  gl: WebGL2RenderingContext;
  tex: WebGLTexture;
  loc: Record<string, WebGLUniformLocation | null>;
}
let state: State | null | undefined;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('effect shader: ' + gl.getShaderInfoLog(s));
  return s;
}

function init(): State | null {
  try {
    const canvas: GLCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(2, 2) : document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false }) as WebGL2RenderingContext | null;
    if (!gl) return null;
    const prog = gl.createProgram()!;
    gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
    gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, FRAG));
    gl.bindAttribLocation(prog, 0, 'a_pos');
    gl.linkProgram(prog);
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('effect program: ' + gl.getProgramInfoLog(prog));
    gl.useProgram(prog);
    gl.bindBuffer(gl.ARRAY_BUFFER, gl.createBuffer());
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
    for (const n of ['u_tex', 'u_res', 'u_effect', 'u_i', 'u_speed', 'u_time', 'u_origin']) loc[n] = gl.getUniformLocation(prog, n);
    gl.uniform1i(loc.u_tex!, 0);
    return { canvas, gl, tex, loc };
  } catch (e) {
    console.warn('Video effects are unavailable here:', e);
    return null;
  }
}

/** Runs effect `index` over a finished frame and returns the GL canvas holding the result, to be drawn at once. */
/** `origin` is where block grids start, as shares of the frame from its top left (an area's corner). */
export function effectPass(src: CanvasImageSource, W: number, H: number, index: number, intensity: number, speed: number, time: number, origin: [number, number] = [0, 0]): GLCanvas | null {
  if (state === undefined) state = init();
  if (!state || W < 1 || H < 1) return null;
  const { gl, canvas, loc } = state;
  if (canvas.width !== W) canvas.width = W;
  if (canvas.height !== H) canvas.height = H;
  try {
    gl.bindTexture(gl.TEXTURE_2D, state.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource);
  } catch {
    return null;
  }
  gl.viewport(0, 0, W, H);
  gl.uniform2f(loc.u_res!, W, H);
  gl.uniform1i(loc.u_effect!, index);
  gl.uniform1f(loc.u_i!, intensity);
  gl.uniform1f(loc.u_speed!, speed);
  gl.uniform1f(loc.u_time!, time);
  gl.uniform2f(loc.u_origin!, origin[0], 1 - origin[1]);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return canvas;
}
