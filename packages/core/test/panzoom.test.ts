import { describe, expect, it } from 'vitest';
import {
  addClip,
  applyPanZoomMove,
  attrGroupsOf,
  clampView,
  createClip,
  createProject,
  panZoomAllPhotos,
  panZoomRect,
  pasteAttributes,
  PANZOOM_MOVES,
  setPanZoom,
  setPanZoomView,
  splitClip,
  swapPanZoom,
  viewAt,
  viewRect,
} from '../src';

describe('pan and zoom', () => {
  it('keeps views inside the picture', () => {
    expect(clampView({ x: 0, y: 1, zoom: 2 })).toEqual({ x: 0.25, y: 0.75, zoom: 2 });
    expect(clampView({ x: 0.2, y: 0.2, zoom: 0.5 })).toEqual({ x: 0.5, y: 0.5, zoom: 1 });
    expect(clampView({ x: 0.5, y: 0.5, zoom: 9 }).zoom).toBe(4);
    expect(viewRect({ x: 0.5, y: 0.5, zoom: 2 })).toEqual({ x: 0.25, y: 0.25, w: 0.5, h: 0.5 });
  });

  it('glides from the start view to the end view, zooming by the same factor each moment', () => {
    const pz = { from: { x: 0.5, y: 0.5, zoom: 1 }, to: { x: 0.5, y: 0.5, zoom: 4 }, ease: 'steady' as const };
    expect(viewAt(pz, 0).zoom).toBeCloseTo(1, 9);
    expect(viewAt(pz, 0.5).zoom).toBeCloseTo(2, 9);
    expect(viewAt(pz, 1).zoom).toBeCloseTo(4, 9);
    const smooth = { ...pz, ease: undefined };
    expect(viewAt(smooth, 0.1).zoom).toBeLessThan(viewAt(pz, 0.1).zoom);
    expect(viewAt(smooth, 0.5).zoom).toBeCloseTo(2, 9);
  });

  it('only photos and videos take it; ready moves, hand edits, swap and clearing', () => {
    const pic = createClip('image', { mediaId: 'p', duration: 4 });
    expect(panZoomRect(pic, 1)).toBeNull();
    expect(applyPanZoomMove(pic, 'zoom-in')).toBe(true);
    expect(pic.panZoom?.move).toBe('zoom-in');
    expect(panZoomRect(pic, 0)).toEqual({ x: 0, y: 0, w: 1, h: 1 });
    expect(panZoomRect(pic, 4)!.w).toBeCloseTo(1 / 1.3, 9);
    expect(swapPanZoom(pic)).toBe(true);
    expect(pic.panZoom?.move).toBe('zoom-out');
    setPanZoomView(pic, 'to', { x: 0.1, zoom: 2 });
    expect(pic.panZoom?.move).toBeUndefined();
    expect(pic.panZoom?.to).toEqual({ x: 0.25, y: 0.5, zoom: 2 });
    setPanZoom(pic, null);
    expect(pic.panZoom).toBeUndefined();
    const txt = createClip('text');
    expect(applyPanZoomMove(txt, 'zoom-in')).toBe(false);
    expect(txt.panZoom).toBeUndefined();
    expect(PANZOOM_MOVES.length).toBe(8);
  });

  it('a split carries the move on across the cut', () => {
    const p = createProject();
    const pic = createClip('image', { mediaId: 'p', duration: 4 });
    addClip(p, pic, { at: 0, toMain: true });
    setPanZoom(pic, { from: { x: 0.5, y: 0.5, zoom: 1 }, to: { x: 0.5, y: 0.5, zoom: 2 } });
    const before = panZoomRect(pic, 1)!;
    const atEnd = panZoomRect(pic, 4)!;
    const right = splitClip(p, pic.id, 1)!;
    expect(panZoomRect(pic, 1)!.w).toBeCloseTo(before.w, 9);
    expect(panZoomRect(right, 0)!.w).toBeCloseTo(before.w, 9);
    expect(panZoomRect(right, 3)!.w).toBeCloseTo(atEnd.w, 9);
    expect(panZoomRect(right, 1.5)!.w).toBeCloseTo(panZoomRect({ panZoom: { from: { x: 0.5, y: 0.5, zoom: 1 }, to: { x: 0.5, y: 0.5, zoom: 2 } }, duration: 4 }, 2.5)!.w, 9);
  });

  it('every photo gets a move different from the one before, and pasting animation carries it', () => {
    const p = createProject();
    const a = createClip('image', { mediaId: 'a', duration: 3 });
    const b = createClip('image', { mediaId: 'b', duration: 3 });
    const v = createClip('video', { mediaId: 'v', duration: 3 });
    addClip(p, a, { at: 0, toMain: true });
    addClip(p, b, { at: 3, toMain: true });
    addClip(p, v, { at: 6, toMain: true });
    expect(panZoomAllPhotos(p)).toBe(2);
    expect(a.panZoom?.move).toBe('zoom-in');
    expect(b.panZoom?.move).toBe('pan-right');
    expect(v.panZoom).toBeUndefined();
    expect(attrGroupsOf(b)).toContain('animation');
    pasteAttributes(b, v, ['animation']);
    expect(v.panZoom?.move).toBe('pan-right');
  });
});
