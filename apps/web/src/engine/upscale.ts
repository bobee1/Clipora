/**
 * The upscale passes, on WebGL2, for a clip drawn bigger than its picture (see upscale.ts in the core package).
 * Pass 1 enlarges with a 4 x 4 Lanczos filter held between the four nearest source pixels, into a texture at the
 * drawn size. Pass 2 sharpens that by pushing each pixel away from the mean of samples three quarters of a source pixel around it,
 * held between those samples, so edges get steeper without halos. Pictures stay premultiplied all the way through.
 * One small GL canvas is shared and must be used at once.
 */
import { sharpenGain, UPSCALE_MAX_SIDE, UPSCALE_REACH, upscaleTarget } from '@clipora/core';

type GLCanvas = OffscreenCanvas | HTMLCanvasElement;

const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const ENLARGE = `#version 300 es
precision highp float;
uniform sampler2D u_src;
uniform vec2 u_srcSize;
in vec2 v_uv;
out vec4 outColor;
const float PI = 3.14159265;
float lz(float x) {
  float a = abs(x);
  if (a < 1e-4) return 1.0;
  if (a >= 2.0) return 0.0;
  float px = PI * a;
  return 2.0 * sin(px) * sin(px * 0.5) / (px * px);
}
vec4 px(ivec2 i) {
  ivec2 m = ivec2(u_srcSize) - 1;
  return texelFetch(u_src, clamp(i, ivec2(0), m), 0);
}
void main() {
  vec2 x = v_uv * u_srcSize - 0.5;
  vec2 i0 = floor(x);
  vec2 f = x - i0;
  ivec2 b = ivec2(i0);
  vec4 wx = vec4(lz(f.x + 1.0), lz(f.x), lz(f.x - 1.0), lz(f.x - 2.0));
  vec4 wy = vec4(lz(f.y + 1.0), lz(f.y), lz(f.y - 1.0), lz(f.y - 2.0));
  wx /= dot(wx, vec4(1.0));
  wy /= dot(wy, vec4(1.0));
  vec4 s = vec4(0.0);
  for (int j = 0; j < 4; j++) {
    vec4 row = px(b + ivec2(-1, j - 1)) * wx.x + px(b + ivec2(0, j - 1)) * wx.y + px(b + ivec2(1, j - 1)) * wx.z + px(b + ivec2(2, j - 1)) * wx.w;
    s += row * wy[j];
  }
  vec4 a = px(b), c = px(b + ivec2(1, 0)), d = px(b + ivec2(0, 1)), e = px(b + ivec2(1, 1));
  vec4 lo = min(min(a, c), min(d, e)), hi = max(max(a, c), max(d, e));
  outColor = clamp(s, lo, hi);
}`;

const SHARPEN = `#version 300 es
precision highp float;
uniform sampler2D u_up;
uniform vec2 u_outSize;
uniform vec2 u_reach;
uniform float u_gain;
in vec2 v_uv;
out vec4 outColor;
vec4 at(vec2 p) { return texture(u_up, p / u_outSize); }
float lu(vec4 c) { return dot(c.rgb, vec3(0.299, 0.587, 0.114)) + c.a * 0.25; }
void main() {
  // Pass 1 wrote the picture upside down into its texture (texture rows count up from the bottom), so read it back
  // the other way up.
  vec2 p = vec2(v_uv.x, 1.0 - v_uv.y) * u_outSize;
  vec4 c = at(p);
  vec2 r = u_reach;
  // Which way the picture changes here (a Sobel gradient at the reach), so the edge is sharpened across itself only.
  float tl = lu(at(p + vec2(-r.x, -r.y))), t = lu(at(p + vec2(0.0, -r.y))), tr = lu(at(p + vec2(r.x, -r.y)));
  float l = lu(at(p + vec2(-r.x, 0.0))), rr = lu(at(p + vec2(r.x, 0.0)));
  float bl = lu(at(p + vec2(-r.x, r.y))), b = lu(at(p + vec2(0.0, r.y))), br = lu(at(p + vec2(r.x, r.y)));
  vec2 g = vec2(tr + 2.0 * rr + br - tl - 2.0 * l - bl, bl + 2.0 * b + br - tl - 2.0 * t - tr);
  float gl = length(g);
  if (gl < 1e-3) { outColor = c; return; }
  vec2 dir = g / gl;
  vec2 tan = vec2(-dir.y, dir.x);
  // Along the edge: smoothed, which takes out the steps of the source pixel grid.
  vec4 cs = (c * 2.0 + at(p + tan * r) + at(p - tan * r) + 0.5 * (at(p + tan * 2.0 * r) + at(p - tan * 2.0 * r))) / 5.0;
  // Across the edge: pushed away from the mean on either side, and held between them so nothing overshoots.
  vec4 a1 = at(p + dir * r), a2 = at(p - dir * r);
  vec4 mean = (a1 + a2) * 0.5;
  vec4 lo = min(cs, min(a1, a2)), hi = max(cs, max(a1, a2));
  vec4 d = cs - mean;
  vec4 calm = min(vec4(1.0), abs(d) / 0.02);
  vec4 o = clamp(cs + u_gain * d * calm, lo, hi);
  // Faint changes (gentle ramps, light noise) keep the plain enlarged value.
  o = mix(c, o, smoothstep(0.01, 0.06, gl));
  o.rgb = min(o.rgb, vec3(o.a));
  outColor = o;
}`;

interface Pass {
  prog: WebGLProgram;
  loc: Record<string, WebGLUniformLocation | null>;
}
interface GLState {
  canvas: GLCanvas;
  gl: WebGL2RenderingContext;
  src: WebGLTexture;
  up: WebGLTexture;
  fbo: WebGLFramebuffer;
  upW: number;
  upH: number;
  enlarge: Pass;
  sharpen: Pass;
}

let state: GLState | null | undefined;

function compile(gl: WebGL2RenderingContext, type: number, src: string): WebGLShader {
  const s = gl.createShader(type)!;
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('upscale shader: ' + gl.getShaderInfoLog(s));
  return s;
}

function program(gl: WebGL2RenderingContext, frag: string, names: string[]): Pass {
  const prog = gl.createProgram()!;
  gl.attachShader(prog, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(prog, compile(gl, gl.FRAGMENT_SHADER, frag));
  gl.bindAttribLocation(prog, 0, 'a_pos');
  gl.linkProgram(prog);
  if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('upscale program: ' + gl.getProgramInfoLog(prog));
  const loc: Record<string, WebGLUniformLocation | null> = {};
  for (const n of names) loc[n] = gl.getUniformLocation(prog, n);
  return { prog, loc };
}

function texture(gl: WebGL2RenderingContext, filter: number): WebGLTexture {
  const t = gl.createTexture()!;
  gl.bindTexture(gl.TEXTURE_2D, t);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, filter);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
  return t;
}

function init(): GLState | null {
  try {
    const canvas: GLCanvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(2, 2) : document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false }) as WebGL2RenderingContext | null;
    if (!gl) return null;
    const enlarge = program(gl, ENLARGE, ['u_src', 'u_srcSize']);
    const sharpen = program(gl, SHARPEN, ['u_up', 'u_outSize', 'u_reach', 'u_gain']);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const src = texture(gl, gl.NEAREST);
    const up = texture(gl, gl.LINEAR);
    const fbo = gl.createFramebuffer()!;
    gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, true);
    return { canvas, gl, src, up, fbo, upW: 0, upH: 0, enlarge, sharpen };
  } catch (e) {
    console.warn('Upscale is not available here:', e);
    return null;
  }
}

export function upscaleOnGpu(): boolean {
  if (state === undefined) state = init();
  return !!state;
}

/**
 * Enlarges a picture to the size it is drawn at (outW x outH), sharply. Returns null when it isn't drawn bigger than
 * it is, when WebGL2 isn't there or the picture can't be read: the clip is then stretched as usual.
 */
export function upscalePicture(src: CanvasImageSource, srcW: number, srcH: number, outW: number, outH: number, u: { sharpness: number }): GLCanvas | null {
  const target = upscaleTarget(srcW, srcH, Math.round(outW), Math.round(outH), UPSCALE_MAX_SIDE);
  if (!target) return null;
  if (state === undefined) state = init();
  if (!state) return null;
  const { gl } = state;
  const { w, h } = target;
  try {
    gl.activeTexture(gl.TEXTURE0);
    gl.bindTexture(gl.TEXTURE_2D, state.src);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource);
  } catch {
    return null;
  }
  // The real size of what was uploaded can differ from what the caller said (a video's own size, say).
  const sw = Math.round(srcW), sh = Math.round(srcH);
  if (state.upW !== w || state.upH !== h) {
    gl.bindTexture(gl.TEXTURE_2D, state.up);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.bindFramebuffer(gl.FRAMEBUFFER, state.fbo);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, state.up, 0);
    state.upW = w;
    state.upH = h;
  }
  // Pass 1, into the texture.
  gl.bindFramebuffer(gl.FRAMEBUFFER, state.fbo);
  gl.viewport(0, 0, w, h);
  gl.useProgram(state.enlarge.prog);
  gl.bindTexture(gl.TEXTURE_2D, state.src);
  gl.uniform1i(state.enlarge.loc.u_src!, 0);
  gl.uniform2f(state.enlarge.loc.u_srcSize!, sw, sh);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  // Pass 2, onto the canvas.
  gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  if (state.canvas.width !== w) state.canvas.width = w;
  if (state.canvas.height !== h) state.canvas.height = h;
  gl.viewport(0, 0, w, h);
  gl.useProgram(state.sharpen.prog);
  gl.bindTexture(gl.TEXTURE_2D, state.up);
  gl.uniform1i(state.sharpen.loc.u_up!, 0);
  gl.uniform2f(state.sharpen.loc.u_outSize!, w, h);
  gl.uniform2f(state.sharpen.loc.u_reach!, Math.max(1, (UPSCALE_REACH * w) / sw), Math.max(1, (UPSCALE_REACH * h) / sh));
  gl.uniform1f(state.sharpen.loc.u_gain!, sharpenGain(u.sharpness));
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return state.canvas;
}
