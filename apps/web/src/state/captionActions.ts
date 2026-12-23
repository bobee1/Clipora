/**
 * Captions on the timeline: made from a subtitle file or from speech, kept as text clips on their own track,
 * styled and re-timed together.
 */
import {
  CAPTION_STYLE,
  captionY,
  captionClips,
  captionGroups,
  clipById,
  createClip,
  joinWords,
  newTrack,
  parseSubtitles,
  textAppearance,
  uid,
  type Clip,
  type Cue,
  type Project,
  type TextStyle,
} from '@clipora/core';
import { edit, editor, toast } from './editor';

/** Applies a style change to every caption of the clip's group, or only to the clip when that is off. */
export const captionScope = { all: true };

/**
 * Puts cues on a new caption track above everything else, as one group. With replace, the project's earlier
 * captions go first; their look carries over to the new ones.
 */
export function placeCaptions(p: Project, cues: Cue[], source: 'auto' | 'file', replace: boolean, offset = 0): Clip[] {
  const old = captionClips(p);
  const look: Partial<TextStyle> = old.length ? textAppearance(old[old.length - 1]!.text!) : CAPTION_STYLE;
  const y = old.length ? old[old.length - 1]!.transform.y : { value: captionY(p.width, p.height) };
  if (replace && old.length) {
    const gone = new Set(old.map((c) => c.id));
    const tracks = new Set(old.map((c) => c.trackId));
    p.clips = p.clips.filter((c) => !gone.has(c.id));
    // A track left empty by the old captions goes too.
    p.tracks = p.tracks.filter((t) => !tracks.has(t.id) || p.clips.some((c) => c.trackId === t.id));
  }
  const track = newTrack('overlay');
  const main = p.tracks.findIndex((t) => t.kind === 'overlay' || t.kind === 'main');
  p.tracks.splice(Math.max(0, main), 0, track);
  const group = uid('cap');
  const made: Clip[] = [];
  for (const q of cues) {
    const start = Math.max(0, q.start + offset);
    const end = q.end + offset;
    if (end - start < 0.05) continue;
    const c = createClip('text', { name: q.text.split('\n')[0]!.slice(0, 40), text: { ...look, content: q.text }, start, duration: end - start });
    c.trackId = track.id;
    c.transform.y = structuredClone(y);
    c.caption = { group, source };
    if (q.words?.length) c.caption.words = q.words.map((w) => ({ w: w.w, t0: w.t0 + offset - start, t1: w.t1 + offset - start }));
    p.clips.push(c);
    made.push(c);
  }
  return made;
}

/** Reads a subtitle file onto the timeline. */
export async function importCaptions(file: File, replace: boolean): Promise<number> {
  let cues: Cue[];
  try {
    cues = parseSubtitles(await file.text());
  } catch {
    cues = [];
  }
  if (!cues.length) {
    toast('No captions found in that file. Clipora reads SubRip (.srt) and WebVTT (.vtt) files.', 5000);
    return 0;
  }
  let first = '';
  edit((p) => {
    const made = placeCaptions(p, cues, 'file', replace);
    first = made[0]?.id ?? '';
  }, []);
  if (first) editor.set({ selection: [first], inspectorTab: 'captions' });
  toast(`${cues.length} ${cues.length === 1 ? 'caption' : 'captions'} added from ${file.name}`);
  return cues.length;
}

/** The clips a style change on this caption should reach. */
export function styleTargets(p: Project, c: Clip): Clip[] {
  if (!c.caption || !captionScope.all) return [c];
  return captionClips(p, c.caption.group);
}

/** Sets the same text style fields on every caption of a group. */
export function styleCaptionGroup(clipId: string, patch: Partial<TextStyle>): void {
  edit((p) => styleGroupIn(p, clipId, patch));
}

/** The same change made inside an edit already under way (for colour pickers that drag). */
export function styleGroupIn(p: Project, clipId: string, patch: Partial<TextStyle>): false | void {
  const c = clipById(p, clipId);
  if (!c?.caption) return false;
  for (const x of captionClips(p, c.caption.group)) x.text = { ...x.text!, ...patch };
}

/** Moves a group's captions earlier (negative) or later in time. */
export function shiftCaptions(group: string, dt: number): void {
  edit((p) => {
    const cs = captionClips(p, group);
    if (!cs.length) return false;
    const d = Math.max(dt, -cs[0]!.start);
    if (Math.abs(d) < 1e-6) return false;
    for (const c of cs) c.start = Math.round((c.start + d) * 1000) / 1000;
  });
}

/** Changes one caption's words; its spoken-word timing is kept only while the words still match. */
export function setCaptionText(clipId: string, content: string): void {
  edit((p) => {
    const c = clipById(p, clipId);
    if (!c?.text || c.text.content === content) return false;
    c.text = { ...c.text, content };
    c.name = content.split('\n')[0]!.slice(0, 40) || 'Caption';
  });
}

/** Joins a caption with the next one of its group. */
export function mergeWithNext(clipId: string): void {
  edit((p) => {
    const c = clipById(p, clipId);
    if (!c?.caption) return false;
    const cs = captionClips(p, c.caption.group);
    const next = cs[cs.indexOf(c) + 1];
    if (!next) return false;
    const end = next.start + next.duration;
    const words = c.caption.words && next.caption?.words ? [...c.caption.words, ...next.caption.words.map((w) => ({ ...w, t0: w.t0 + next.start - c.start, t1: w.t1 + next.start - c.start }))] : undefined;
    c.text = { ...c.text!, content: words ? joinWords(words.map((w) => w.w)) : `${c.text!.content} ${next.text!.content}` };
    c.name = c.text.content.slice(0, 40);
    c.duration = end - c.start;
    if (words) c.caption.words = words;
    else delete c.caption.words;
    p.clips = p.clips.filter((x) => x.id !== next.id);
  }, [clipId]);
}

/** Splits a caption in two at a place in its text; the time is shared by the words, or by the letters. */
export function splitCaption(clipId: string, at: number): void {
  edit((p) => {
    const c = clipById(p, clipId);
    if (!c?.caption || !c.text) return false;
    const text = c.text.content;
    const a = text.slice(0, at).trim();
    const b = text.slice(at).trim();
    if (!a || !b) return false;
    let cut = c.duration * (a.length / (a.length + b.length));
    let wa = c.caption.words;
    let wb: typeof wa;
    if (wa?.length) {
      const n = a.split(/\s+/).length;
      if (n < wa.length) {
        cut = (wa[n - 1]!.t1 + wa[n]!.t0) / 2;
        wb = wa.slice(n).map((w) => ({ ...w, t0: w.t0 - cut, t1: w.t1 - cut }));
        wa = wa.slice(0, n);
      } else wa = wb = undefined;
    }
    const second = structuredClone(c);
    second.id = uid('c');
    second.start = c.start + cut;
    second.duration = c.duration - cut;
    second.text = { ...c.text, content: b };
    second.name = b.slice(0, 40);
    c.duration = cut;
    c.text = { ...c.text, content: a };
    c.name = a.slice(0, 40);
    if (wa && wb) {
      c.caption.words = wa;
      second.caption!.words = wb;
    } else {
      delete c.caption.words;
      delete second.caption!.words;
    }
    p.clips.push(second);
  }, [clipId]);
}

/** Deletes a whole group of captions, and its track if nothing else is on it. */
export function deleteCaptionGroup(group: string): void {
  edit((p) => {
    const cs = captionClips(p, group);
    if (!cs.length) return false;
    const gone = new Set(cs.map((c) => c.id));
    const tracks = new Set(cs.map((c) => c.trackId));
    p.clips = p.clips.filter((c) => !gone.has(c.id));
    p.tracks = p.tracks.filter((t) => !tracks.has(t.id) || p.clips.some((c) => c.trackId === t.id));
  }, []);
}

export { captionGroups };
