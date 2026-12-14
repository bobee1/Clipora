import { clipById, getAnimated, hasKeys, keyIndexAt, setAnimated, toggleKey, type AnimatedProp, type Clip, type Project } from '@clipora/core';
import { edit, getPlayhead } from '../state/editor';
import { keyTime } from '../state/keys';
import type { KeyframeControl } from './controls';

/** Time inside the clip for timeline time t, held to the clip. */
export function localT(c: Clip, t: number): number {
  return Math.min(c.duration, Math.max(0, t - c.start));
}

/** Wraps a change to one clip as an edit on a project copy. */
export function withClip(id: string, fn: (c: Clip, d: Project) => void) {
  return (d: Project) => {
    const c = clipById(d, id);
    if (c) fn(c, d);
  };
}

/** The keyframe button state for one value of a clip at timeline time t. */
export function kfControl(c: Clip, prop: AnimatedProp, t: number, fps: number): KeyframeControl {
  const kt = keyTime(c, t, fps);
  const a = getAnimated(c, prop);
  return {
    on: kt !== null && keyIndexAt(a, kt) >= 0,
    animated: hasKeys(a),
    disabled: kt === null,
    toggle: () => {
      const at = keyTime(c, getPlayhead(), fps);
      if (at === null) return;
      edit(withClip(c.id, (cc) => setAnimated(cc, prop, toggleKey(getAnimated(cc, prop), at))));
    },
  };
}
