// Step 143 check: the browser can draw on the graphics card (WebGL 2) the way Clipora's looks, effects and styles
// do: on an OffscreenCanvas or, failing that, a page canvas, from each kind of picture Clipora hands it.
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const { chromium } = require('./engine.cjs');
const URL = process.argv[2] || 'http://localhost:8767/';
const browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined, args: ['--no-sandbox', '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] });
const page = await browser.newPage();
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
await page.goto(URL);
await page.waitForFunction(() => !!window.__clipora, null, { timeout: 60000 });
const r = await page.evaluate(async () => {
  const out = {};
  const VS = `#version 300 es
in vec2 p; out vec2 uv; void main(){ uv = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }`;
  const FS = `#version 300 es
precision highp float; uniform sampler2D t; in vec2 uv; out vec4 o; void main(){ vec4 c = texture(t, uv); o = vec4(1.0 - c.rgb, 1.0); }`;
  const src = document.createElement('canvas');
  src.width = src.height = 8;
  const sx = src.getContext('2d');
  sx.fillStyle = 'rgb(200,40,40)';
  sx.fillRect(0, 0, 8, 8);
  const kinds = {
    canvas: () => src,
    bitmap: () => createImageBitmap(src),
    imagedata: () => sx.getImageData(0, 0, 8, 8),
    videoframe: () => (typeof VideoFrame === 'function' ? new VideoFrame(src, { timestamp: 0 }) : null),
  };
  const tryOn = async (canvas) => {
    const gl = canvas.getContext('webgl2', { premultipliedAlpha: true, preserveDrawingBuffer: true, antialias: false });
    if (!gl) return { gl: false };
    const res = { gl: true, renderer: gl.getParameter(gl.RENDERER) };
    const sh = (t, s) => { const x = gl.createShader(t); gl.shaderSource(x, s); gl.compileShader(x); if (!gl.getShaderParameter(x, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(x)); return x; };
    const pr = gl.createProgram();
    gl.attachShader(pr, sh(gl.VERTEX_SHADER, VS));
    gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, FS));
    gl.bindAttribLocation(pr, 0, 'p');
    gl.linkProgram(pr);
    gl.useProgram(pr);
    const b = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, b);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);
    gl.enableVertexAttribArray(0);
    gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    const tex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, tex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    for (const [k, make] of Object.entries(kinds)) {
      try {
        const s = await make();
        if (!s) { res[k] = 'none'; continue; }
        gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, s);
        s.close?.();
        gl.viewport(0, 0, canvas.width, canvas.height);
        gl.drawArrays(gl.TRIANGLES, 0, 3);
        const px = new Uint8Array(4);
        gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px);
        res[k] = `${px[0]},${px[1]},${px[2]}${gl.getError() ? ' glerror ' + gl.getError() : ''}`;
      } catch (e) {
        res[k] = 'threw ' + String(e).slice(0, 80);
      }
    }
    return res;
  };
  try { out.offscreen = typeof OffscreenCanvas === 'function' ? await tryOn(new OffscreenCanvas(4, 4)) : 'none'; } catch (e) { out.offscreen = 'threw ' + e; }
  const c = document.createElement('canvas'); c.width = c.height = 4;
  try { out.page = await tryOn(c); } catch (e) { out.page = 'threw ' + e; }
  out.clipora = window.__clipora.gpu?.() ?? null;
  return out;
});
console.log('note: ' + JSON.stringify(r));
const good = (x) => x && x.gl && ['canvas', 'bitmap', 'imagedata'].every((k) => x[k] === '55,215,215');
let fails = 0;
const ok = (c, m) => { console.log((c ? 'PASS ' : 'FAIL ') + m); if (!c) fails++; };
ok(good(r.offscreen) || good(r.page), `WebGL 2 draws a picture on the graphics card (offscreen ${r.offscreen?.gl}, page ${r.page?.gl}, ${r.offscreen?.renderer || r.page?.renderer || ''})`);
ok(errs.length === 0, 'no page errors: ' + errs.join(' | '));
await browser.close();
process.exitCode = fails ? 1 : 0;
