/**
 * GPU passes that use measured motion: in-between frames for smooth slow motion, and motion blur.
 * Flow fields come from the block matcher in core, measured on small grey pictures, and are spread across the
 * full-size picture by the GPU's own filtering.
 */
import type { FlowField } from '@clipora/core';

type Src = TexImageSource;

const VS = `#version 300 es
in vec2 aPos;
out vec2 vUv;
void main() {
  vUv = aPos * 0.5 + 0.5;
  vUv.y = 1.0 - vUv.y;
  gl_Position = vec4(aPos, 0.0, 1.0);
}`;

const TWEEN = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uA;
uniform sampler2D uB;
uniform sampler2D uF;
uniform float uS;
uniform int uMode;
void main() {
  if (uMode == 0) { o = mix(texture(uA, vUv), texture(uB, vUv), uS); return; }
  vec2 f = texture(uF, vUv).xy;
  vec4 a = texture(uA, vUv - uS * f);
  vec4 b = texture(uB, vUv + (1.0 - uS) * f);
  // Where the two warped frames disagree, something was covered or uncovered: lean on the nearer frame.
  float d = length(a.rgb - b.rgb);
  float k = smoothstep(0.12, 0.4, d);
  float w = mix(uS, uS < 0.5 ? 0.0 : 1.0, k);
  o = mix(a, b, w);
}`;

const BLUR = `#version 300 es
precision highp float;
in vec2 vUv;
out vec4 o;
uniform sampler2D uA;
uniform sampler2D uN;
uniform sampler2D uP;
uniform float uAmt;
uniform float uBlend;
uniform int uDir;
const int N = 24;
void main() {
  vec2 fn = texture(uN, vUv).xy;
  vec2 fp = texture(uP, vUv).xy;
  vec4 acc = vec4(0.0);
  for (int i = 0; i < N; i++) {
    float s = (float(i) + 0.5) / float(N);
    float tau;
    if (uDir == 1) tau = s * uAmt;
    else if (uDir == 2) tau = -s * uAmt;
    else tau = (s - 0.5) * uAmt;
    // A point seen tau frames later (or earlier) sits along the motion toward the next (or the last) frame.
    vec2 off = tau >= 0.0 ? fn * tau : fp * (-tau);
    acc += texture(uA, vUv - off);
  }
  o = mix(texture(uA, vUv), acc / float(N), uBlend);
}`;

interface Gl {
  gl: WebGL2RenderingContext;
  canvas: OffscreenCanvas | HTMLCanvasElement;
  tween: WebGLProgram;
  blur: WebGLProgram;
  tex: WebGLTexture[];
}

let state: Gl | null | undefined;

function compile(gl: WebGL2RenderingContext, fs: string): WebGLProgram {
  const p = gl.createProgram()!;
  for (const [type, src] of [[gl.VERTEX_SHADER, VS], [gl.FRAGMENT_SHADER, fs]] as const) {
    const s = gl.createShader(type)!;
    gl.shaderSource(s, src);
    gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(s) ?? 'shader');
    gl.attachShader(p, s);
  }
  gl.bindAttribLocation(p, 0, 'aPos');
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(p) ?? 'link');
  return p;
}

function setup(): Gl | null {
  if (state !== undefined) return state;
  try {
    const canvas = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(2, 2) : document.createElement('canvas');
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: false, preserveDrawingBuffer: true }) as WebGL2RenderingContext | null;
    if (!gl) return (state = null);
    const tween = compile(gl, TWEEN);
    const blur = compile(gl, BLUR);
    const buf = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, buf);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const tex = [0, 1, 2].map(() => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    });
    // Flow textures: small, two channels, filtered.
    const flowTex = [0, 1].map(() => {
      const t = gl.createTexture()!;
      gl.bindTexture(gl.TEXTURE_2D, t);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
      return t;
    });
    state = { gl, canvas, tween, blur, tex: [...tex, ...flowTex] };
  } catch {
    state = null;
  }
  return state;
}

export function motionOnGpu(): boolean {
  return !!setup();
}

function picture(g: Gl, unit: number, src: Src): void {
  const gl = g.gl;
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, g.tex[unit]!);
  gl.pixelStorei(gl.UNPACK_FLIP_Y_WEBGL, false);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src);
}

/**
 * The flow field as a texture of motion in shares of the picture. Each vector is widened to the strongest of its
 * neighbours, so moving things smear past their own edges the way real motion blur does.
 */
function flow(g: Gl, unit: number, slot: number, f: FlowField, spread: boolean): void {
  const gl = g.gl;
  const data = new Float32Array(f.gw * f.gh * 2);
  for (let j = 0; j < f.gh; j++)
    for (let i = 0; i < f.gw; i++) {
      let bx = f.vx[j * f.gw + i]!, by = f.vy[j * f.gw + i]!;
      if (spread) {
        let best = bx * bx + by * by;
        for (let dj = -1; dj <= 1; dj++)
          for (let di = -1; di <= 1; di++) {
            const a = i + di, b = j + dj;
            if (a < 0 || b < 0 || a >= f.gw || b >= f.gh) continue;
            const x = f.vx[b * f.gw + a]!, y = f.vy[b * f.gw + a]!;
            if (x * x + y * y > best) {
              best = x * x + y * y;
              bx = x;
              by = y;
            }
          }
      }
      data[(j * f.gw + i) * 2] = bx / f.w;
      data[(j * f.gw + i) * 2 + 1] = by / f.h;
    }
  gl.activeTexture(gl.TEXTURE0 + unit);
  gl.bindTexture(gl.TEXTURE_2D, g.tex[slot]!);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RG16F, f.gw, f.gh, 0, gl.RG, gl.FLOAT, data);
}

function size(g: Gl, w: number, h: number): void {
  if (g.canvas.width !== w || g.canvas.height !== h) {
    g.canvas.width = w;
    g.canvas.height = h;
  }
  g.gl.viewport(0, 0, w, h);
}

/**
 * A frame s of the way from a to b (0 to 1). `mode` 'blend' fades between them; 'flow' moves each part along the
 * measured motion first. Returns the GPU canvas, valid until the next call, or null without WebGL2.
 */
export function tweenFrames(a: Src, b: Src, f: FlowField | null, s: number, mode: 'blend' | 'flow', w: number, h: number): OffscreenCanvas | HTMLCanvasElement | null {
  const g = setup();
  if (!g) return null;
  const gl = g.gl;
  size(g, w, h);
  gl.useProgram(g.tween);
  picture(g, 0, a);
  picture(g, 1, b);
  const useFlow = mode === 'flow' && !!f;
  if (useFlow) flow(g, 2, 3, f!, false);
  gl.uniform1i(gl.getUniformLocation(g.tween, 'uA'), 0);
  gl.uniform1i(gl.getUniformLocation(g.tween, 'uB'), 1);
  gl.uniform1i(gl.getUniformLocation(g.tween, 'uF'), 2);
  gl.uniform1f(gl.getUniformLocation(g.tween, 'uS'), s);
  gl.uniform1i(gl.getUniformLocation(g.tween, 'uMode'), useFlow ? 1 : 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  return g.canvas;
}

/**
 * Motion blur on frame a: smeared along its motion toward the next frame (fn) and from the last one (fp).
 * amount is in frames of motion; blend 0 to 1 mixes it over the sharp frame.
 */
export function blurFrame(
  a: Src,
  fn: FlowField,
  fp: FlowField,
  amount: number,
  blend: number,
  dir: 'both' | 'forward' | 'backward',
  w: number,
  h: number,
): OffscreenCanvas | HTMLCanvasElement | null {
  const g = setup();
  if (!g) return null;
  const gl = g.gl;
  size(g, w, h);
  gl.useProgram(g.blur);
  picture(g, 0, a);
  flow(g, 1, 3, fn, true);
  flow(g, 2, 4, fp, true);
  gl.uniform1i(gl.getUniformLocation(g.blur, 'uA'), 0);
  gl.uniform1i(gl.getUniformLocation(g.blur, 'uN'), 1);
  gl.uniform1i(gl.getUniformLocation(g.blur, 'uP'), 2);
  gl.uniform1f(gl.getUniformLocation(g.blur, 'uAmt'), amount);
  gl.uniform1f(gl.getUniformLocation(g.blur, 'uBlend'), blend);
  gl.uniform1i(gl.getUniformLocation(g.blur, 'uDir'), dir === 'forward' ? 1 : dir === 'backward' ? 2 : 0);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  return g.canvas;
}
