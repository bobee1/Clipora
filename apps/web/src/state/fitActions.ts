import { balancedBreak, fitInFrame, setRatio, type Animated, type Clip, type Project, type Ratio } from '@clipora/core';
import { baseSize } from '../engine/compositor';
import { edit, editor, toast } from './editor';

/** A line may be split in two to fit, unless its parts are styled one by one, it is curved, or it rolls. */
function canWrap(c: Clip): boolean {
  const t = c.text!;
  return !t.spans?.length && !t.curve && !t.scroll && !t.content.includes('\n');
}

function scaleAnimated(a: Animated, f: number): void {
  a.value *= f;
  for (const k of a.keys ?? []) k.v *= f;
}

function shiftAnimated(a: Animated, to: number): void {
  const d = to - a.value;
  a.value = to;
  for (const k of a.keys ?? []) k.v += d;
}

export interface FitReport {
  moved: number;
  /** Lines split in two to fit, rather than shrunk. */
  wrapped: number;
}

/**
 * Brings every text and caption inside the frame's safe area (step 131): a line too wide is split in two where that
 * keeps it bigger, otherwise shrunk; anything past an edge, or under a phone app's bars in a tall frame, is moved in.
 * Text templates size themselves to the frame and are left alone.
 */
export function fitTextToFrame(d: Project): FitReport {
  const out: FitReport = { moved: 0, wrapped: 0 };
  const frame = { w: d.width, h: d.height };
  for (const c of d.clips) {
    if (c.kind !== 'text' || !c.text || c.textTemplate || c.text.scroll) continue;
    const sc = c.transform.scale.value;
    const at = { x: c.transform.x.value, y: c.transform.y.value };
    const b = baseSize(d, c, null);
    let fit = fitInFrame({ w: b.w * sc, h: b.h * sc }, at, frame);
    if (fit.f < 0.999 && canWrap(c)) {
      const two = balancedBreak(c.text.content);
      if (two) {
        const b2 = baseSize(d, { ...c, text: { ...c.text, content: two } }, null);
        const fit2 = fitInFrame({ w: b2.w * sc, h: b2.h * sc }, at, frame);
        if (fit2.f > fit.f + 0.03) {
          c.text.content = two;
          fit = { ...fit2, changed: true };
          out.wrapped++;
        }
      }
    }
    if (!fit.changed) continue;
    if (fit.f < 0.999) scaleAnimated(c.transform.scale, fit.f);
    shiftAnimated(c.transform.x, fit.x);
    shiftAnimated(c.transform.y, fit.y);
    out.moved++;
  }
  return out;
}

function say(r: FitReport, where: string): void {
  const n = r.moved;
  const what = n === 1 ? 'caption or text' : 'captions and texts';
  toast(`Fitted ${n} ${what} to ${where}${r.wrapped ? ` (${r.wrapped} split onto two lines)` : ''}. Undo puts them back.`, 6000);
}

/**
 * Changes the video's shape, then fits its captions and text to the new frame as a second change, so a single
 * undo puts the text back while keeping the new shape.
 */
export function changeRatio(r: Ratio): void {
  if (editor.get().project.ratio === r) return;
  edit((d) => setRatio(d, r));
  let rep: FitReport = { moved: 0, wrapped: 0 };
  edit((d) => {
    rep = fitTextToFrame(d);
    return rep.moved > 0 ? undefined : false;
  });
  if (rep.moved) say(rep, `the ${r} frame`);
}

/** The Fit text to frame button: the same fitting, for text added or changed after the shape was set. */
export function fitTextNow(): number {
  let rep: FitReport = { moved: 0, wrapped: 0 };
  edit((d) => {
    rep = fitTextToFrame(d);
    return rep.moved > 0 ? undefined : false;
  });
  if (rep.moved) say(rep, 'the frame');
  else toast('All captions and text already fit the frame.');
  return rep.moved;
}
