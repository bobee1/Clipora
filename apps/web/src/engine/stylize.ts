/**
 * The stylize pass, on WebGL2: draws a picture as a cartoon, comic, painting, sketch, pop art or neon. One shader
 * with a branch per style (see STYLES in the core package); the sizes it works at grow with the picture, so a style
 * looks the same in the preview and in a 4K export. One small GL canvas is shared and must be used at once.
 */
type GLCanvas = OffscreenCanvas | HTMLCanvasElement;

const VERT = `#version 300 es
in vec2 a_pos;
out vec2 v_uv;
void main() {
  v_uv = vec2(a_pos.x * 0.5 + 0.5, 0.5 - a_pos.y * 0.5);
  gl_Position = vec4(a_pos, 0.0, 1.0);
}`;

const FRAG = `#version 300 es
precision highp float;
uniform sampler2D u_tex;
uniform vec2 u_res;
uniform int u_style;
uniform float u_strength;
uniform float u_detail;
in vec2 v_uv;
out vec4 outColor;

float sc;

float luma(vec3 c) { return dot(c, vec3(0.299, 0.587, 0.114)); }
vec3 at(vec2 p) { return texture(u_tex, p / u_res).rgb; }
float lat(vec2 p) { return luma(at(p)); }

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
float noise(vec2 p) {
  vec2 i = floor(p), f = fract(p);
  f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1, 0)), f.x), mix(hash(i + vec2(0, 1)), hash(i + vec2(1, 1)), f.x), f.y);
}

// How strongly the brightness changes around p, sampled d pixels out.
float edge(vec2 p, float d) {
  float tl = lat(p + vec2(-d, -d)), t = lat(p + vec2(0, -d)), tr = lat(p + vec2(d, -d));
  float l = lat(p + vec2(-d, 0)), r = lat(p + vec2(d, 0));
  float bl = lat(p + vec2(-d, d)), b = lat(p + vec2(0, d)), br = lat(p + vec2(d, d));
  float gx = -tl - 2.0 * l - bl + tr + 2.0 * r + br;
  float gy = -tl - 2.0 * t - tr + bl + 2.0 * b + br;
  return length(vec2(gx, gy));
}

// Edge-keeping smoothing: of the four squares around p, the colour of the calmest one.
vec3 kuwahara(vec2 p, float r) {
  vec3 best = at(p);
  float bestVar = 1e9;
  float s = r / 3.0;
  for (int q = 0; q < 4; q++) {
    vec2 dir = vec2(q == 0 || q == 2 ? -1.0 : 1.0, q < 2 ? -1.0 : 1.0);
    vec3 sum = vec3(0.0);
    float sl = 0.0, sl2 = 0.0;
    for (int j = 0; j < 4; j++) {
      for (int i = 0; i < 4; i++) {
        vec3 c = at(p + dir * vec2(float(i), float(j)) * s);
        float l = luma(c);
        sum += c;
        sl += l;
        sl2 += l * l;
      }
    }
    vec3 m = sum / 16.0;
    float v = sl2 / 16.0 - (sl / 16.0) * (sl / 16.0);
    if (v < bestVar) {
      bestVar = v;
      best = m;
    }
  }
  return best;
}

vec3 saturate(vec3 c, float k) {
  float l = luma(c);
  return clamp(mix(vec3(l), c, k), 0.0, 1.0);
}
vec3 posterize(vec3 c, float n) { return min(floor(c * n), n - 1.0) / (n - 1.0); }

vec3 hsv2rgb(vec3 c) {
  vec3 p = abs(fract(c.xxx + vec3(0.0, 2.0 / 3.0, 1.0 / 3.0)) * 6.0 - 3.0);
  return c.z * mix(vec3(1.0), clamp(p - 1.0, 0.0, 1.0), c.y);
}
float hueOf(vec3 c) {
  float mx = max(c.r, max(c.g, c.b)), mn = min(c.r, min(c.g, c.b));
  float d = mx - mn;
  if (d < 1e-4) return 0.0;
  float h = mx == c.r ? (c.g - c.b) / d : mx == c.g ? 2.0 + (c.b - c.r) / d : 4.0 + (c.r - c.g) / d;
  return fract(h / 6.0);
}

// A pencil drawing's grey: outlines plus diagonal shading in the dark parts, on slightly grainy paper.
float pencil(vec2 p, float l) {
  float e = edge(p, sc);
  float v = 1.0 - smoothstep(0.06, 0.45 - 0.25 * u_detail, e);
  float h = fract((p.x + p.y) / (4.0 * sc));
  float h2 = fract((p.x - p.y) / (4.0 * sc));
  float shade = 1.0 - smoothstep(0.15, 0.65, l);
  v *= mix(1.0, 0.55 + 0.45 * step(0.45, h), shade);
  v *= mix(1.0, 0.6 + 0.4 * step(0.45, h2), shade * shade);
  v *= 0.95 + 0.05 * noise(p / (1.5 * sc));
  return clamp(v, 0.0, 1.0);
}

void main() {
  vec2 p = v_uv * u_res;
  sc = max(1.0, min(u_res.x, u_res.y) / 540.0);
  vec4 src = texture(u_tex, v_uv);
  vec3 o = src.rgb;
  vec3 c = o;
  if (u_style == 1) {
    // Cartoon
    c = saturate(kuwahara(p, 2.5 * sc), 1.2);
    c = posterize(c, mix(4.0, 8.0, u_detail));
    float line = smoothstep(0.22 - 0.1 * u_detail, 0.5, edge(p, sc));
    c *= 1.0 - 0.9 * line;
  } else if (u_style == 2) {
    // Comic: bold inks, thick lines, print dots in the shadows
    vec3 k = kuwahara(p, 2.0 * sc);
    float l = luma(k);
    c = posterize(saturate(k, 1.6), mix(3.0, 5.0, u_detail));
    float cell = 6.0 * sc;
    vec2 q = mat2(0.7071, -0.7071, 0.7071, 0.7071) * p / cell;
    float dotR = (1.0 - smoothstep(0.15, 0.65, l)) * 0.5;
    float dots = 1.0 - smoothstep(dotR - 0.08, dotR + 0.08, length(fract(q) - 0.5));
    c = mix(c, c * 0.45, dots * 0.85);
    float line = smoothstep(0.18, 0.4, max(edge(p, 1.5 * sc), edge(p, 2.5 * sc) * 0.8));
    c *= 1.0 - line;
  } else if (u_style == 3) {
    // Oil paint
    c = saturate(kuwahara(p, mix(5.5, 2.5, u_detail) * sc), 1.35);
    c = clamp((c - 0.5) * 1.12 + 0.5, 0.0, 1.0);
    // Brush strokes: long marks one way, shorter ones across, lit from the top left like thick paint.
    float a = noise(vec2(p.x / (2.0 * sc), p.y / (8.0 * sc)));
    float b = noise(vec2((p.x + p.y) / (9.0 * sc), (p.x - p.y) / (2.5 * sc)));
    float stroke = mix(a, b, 0.4);
    float lit = stroke - noise(vec2((p.x + 1.5 * sc) / (2.0 * sc), (p.y + 1.5 * sc) / (8.0 * sc)));
    c *= 0.84 + 0.26 * stroke;
    c += 0.12 * lit;
  } else if (u_style == 4) {
    // Watercolour
    vec3 k = kuwahara(p, 3.0 * sc);
    c = mix(posterize(saturate(k, 1.1), mix(5.0, 9.0, u_detail)), vec3(1.0), 0.22);
    float e = edge(p, 1.5 * sc);
    c *= 1.0 - 0.35 * smoothstep(0.08, 0.4, e);
    float paper = noise(p / (3.0 * sc)) * 0.6 + noise(p / (11.0 * sc)) * 0.4;
    c *= 0.9 + 0.1 * paper;
    c = mix(c, vec3(0.98, 0.97, 0.94), 0.06);
  } else if (u_style == 5) {
    // Pencil
    c = vec3(pencil(p, luma(o)));
  } else if (u_style == 6) {
    // Colour pencil
    float v = pencil(p, luma(o));
    vec3 tint = mix(vec3(1.0), saturate(kuwahara(p, 2.0 * sc), 1.3), 0.6);
    c = tint * v;
  } else if (u_style == 7) {
    // Pop art: four inks by brightness, thin black lines
    float l = luma(kuwahara(p, 1.5 * sc));
    c = l < 0.25 ? vec3(0.1, 0.05, 0.35) : l < 0.5 ? vec3(0.95, 0.1, 0.55) : l < 0.72 ? vec3(0.0, 0.75, 1.0) : vec3(1.0, 0.92, 0.2);
    c *= 1.0 - smoothstep(0.25, 0.5, edge(p, sc));
  } else if (u_style == 8) {
    // Neon: outlines in the picture's own hues, glowing on black
    float e = smoothstep(0.08, 0.35 - 0.15 * u_detail, edge(p, sc));
    float glow = 0.0;
    for (int i = 0; i < 8; i++) {
      float a = float(i) * 0.7854;
      glow += smoothstep(0.08, 0.35, edge(p + vec2(cos(a), sin(a)) * 3.0 * sc, sc));
    }
    glow /= 8.0;
    vec3 hue = hsv2rgb(vec3(hueOf(o), 0.85, 1.0));
    c = hue * clamp(e * 1.2 + glow * 0.55, 0.0, 1.0) + vec3(0.02, 0.02, 0.05);
  }
  outColor = vec4(mix(o, clamp(c, 0.0, 1.0), u_strength) * src.a, src.a);
}`;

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
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) throw new Error('stylize shader: ' + gl.getShaderInfoLog(s));
  return s;
}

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
    if (!gl.getProgramParameter(prog, gl.LINK_STATUS)) throw new Error('stylize program: ' + gl.getProgramInfoLog(prog));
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
    gl.pixelStorei(gl.UNPACK_PREMULTIPLY_ALPHA_WEBGL, false);
    const loc: Record<string, WebGLUniformLocation | null> = {};
    for (const n of ['u_tex', 'u_res', 'u_style', 'u_strength', 'u_detail']) loc[n] = gl.getUniformLocation(prog, n);
    gl.uniform1i(loc.u_tex!, 0);
    return { canvas, gl, tex, loc };
  } catch (e) {
    console.warn('Stylize is not available here:', e);
    return null;
  }
}

export function stylizeOnGpu(): boolean {
  if (state === undefined) state = init();
  return !!state;
}

const MAX_SIDE = 2048;

/**
 * Draws a picture in a style into the shared GL canvas, at about outW x outH (never larger than the source).
 * Returns null when WebGL2 isn't available or the picture can't be read, so the clip shows as it is.
 */
export function stylizePicture(
  src: CanvasImageSource,
  srcW: number,
  srcH: number,
  outW: number,
  outH: number,
  st: { code: number; strength: number; detail: number },
): GLCanvas | null {
  if (state === undefined) state = init();
  if (!state || !srcW || !srcH) return null;
  const { gl, loc } = state;
  const f = Math.min(1, srcW / Math.max(1, outW), srcH / Math.max(1, outH));
  let w = Math.max(1, Math.round(outW * f));
  let h = Math.max(1, Math.round(outH * f));
  const cap = Math.min(1, MAX_SIDE / Math.max(w, h));
  w = Math.max(1, Math.round(w * cap));
  h = Math.max(1, Math.round(h * cap));
  if (state.canvas.width !== w) state.canvas.width = w;
  if (state.canvas.height !== h) state.canvas.height = h;
  try {
    gl.bindTexture(gl.TEXTURE_2D, state.tex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, src as TexImageSource);
  } catch {
    return null;
  }
  gl.viewport(0, 0, w, h);
  gl.uniform2f(loc.u_res!, w, h);
  gl.uniform1i(loc.u_style!, st.code);
  gl.uniform1f(loc.u_strength!, st.strength);
  gl.uniform1f(loc.u_detail!, st.detail);
  gl.clearColor(0, 0, 0, 0);
  gl.clear(gl.COLOR_BUFFER_BIT);
  gl.drawArrays(gl.TRIANGLES, 0, 3);
  return state.canvas;
}
