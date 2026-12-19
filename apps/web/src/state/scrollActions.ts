import { addClip, clipById, constant, createClip, creditsStyle, setScroll, tickerStyle, type TextScroll } from '@clipora/core';
import { edit, editor, getPlayhead } from './editor';

/** Adds ready-made rolling credits (10 seconds, moving up) or a news ticker (8 seconds, low in the frame) and selects it. */
export function addScrollingText(kind: 'credits' | 'ticker', at?: number): void {
  const credits = kind === 'credits';
  const style = credits ? creditsStyle() : tickerStyle();
  const clip = createClip('text', { name: credits ? 'Credits' : 'Ticker', text: style, duration: credits ? 10 : 8 });
  if (!credits) clip.transform.y = constant(0.38);
  edit((p) => {
    addClip(p, clip, { at: at ?? getPlayhead(), toMain: false });
  }, [clip.id]);
  editor.set({ inspectorTab: 'anim' });
}

/** Changes a text clip's scroll, as one undo step; null turns it off. */
export function setScrollValue(id: string, s: Partial<TextScroll> | null): void {
  edit((d) => {
    const c = clipById(d, id);
    if (c) setScroll(c, s);
  });
}
