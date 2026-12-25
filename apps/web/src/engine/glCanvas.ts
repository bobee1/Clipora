/** A canvas the looks, effects and styles draw on with the graphics card (WebGL 2). */
export type GLCanvas = OffscreenCanvas | HTMLCanvasElement;

/**
 * A small WebGL 2 canvas: an OffscreenCanvas where the browser draws WebGL on one, or else a page canvas. Safari
 * before 17 (iOS 16) has OffscreenCanvas but only for 2D drawing, so without the second try every look, effect and
 * style would be skipped there.
 */
export function webgl2Canvas(attrs: WebGLContextAttributes): { canvas: GLCanvas; gl: WebGL2RenderingContext } | null {
  if (typeof OffscreenCanvas !== 'undefined') {
    try {
      const canvas = new OffscreenCanvas(2, 2);
      const gl = canvas.getContext('webgl2', attrs) as WebGL2RenderingContext | null;
      if (gl) return { canvas, gl };
    } catch {
      // try a page canvas
    }
  }
  if (typeof document === 'undefined') return null;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 2;
  const gl = canvas.getContext('webgl2', attrs) as WebGL2RenderingContext | null;
  return gl ? { canvas, gl } : null;
}
