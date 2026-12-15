/** Text templates on the timeline: adding, filling in their words, colours and swapping one for another. */
import { addClip, addTrack, clipById, createClip, type Clip, type Project } from '@clipora/core';
import { edit, editor, getPlayhead } from './editor';
import { templateById } from '../texttemplates/library';

const joined = (texts: string[]) => texts.filter((x) => x.trim()).join('\n');

/** Puts a text template at the playhead (or at `at`), at its own length, and selects it. */
export function addTextTemplate(id: string, at?: number, place: { trackId?: string; newTrack?: boolean } = {}): string | null {
  const def = templateById(id);
  if (!def) return null;
  const texts = def.fields.map((f) => f.text);
  const clip = createClip('text', {
    name: def.name,
    duration: def.duration,
    text: { content: joined(texts), font: def.font, color: def.color },
  });
  clip.textTemplate = { id, texts, accent: def.accent };
  if (def.place) {
    clip.transform.x = { value: def.place.x };
    clip.transform.y = { value: def.place.y };
  }
  edit((p: Project) => {
    const trackId = place.newTrack ? addTrack(p, 'overlay').id : place.trackId;
    addClip(p, clip, { at: at ?? getPlayhead(), trackId, toMain: false });
  }, [clip.id]);
  editor.set({ inspectorTab: 'template' });
  return clip.id;
}

function sync(c: Clip): void {
  c.text = { ...c.text!, content: joined(c.textTemplate!.texts) };
}

/** Changes one of a template's words. */
export function setTemplateText(clipId: string, i: number, value: string): void {
  edit((p) => {
    const c = clipById(p, clipId);
    if (!c?.textTemplate || c.textTemplate.texts[i] === value) return false;
    c.textTemplate = { ...c.textTemplate, texts: c.textTemplate.texts.map((x, j) => (j === i ? value : x)) };
    sync(c);
  });
}

/** For colour pickers, inside an edit already under way. */
export function setTemplateAccentIn(p: Project, clipId: string, accent: string): false | void {
  const c = clipById(p, clipId);
  if (!c?.textTemplate) return false;
  c.textTemplate = { ...c.textTemplate, accent };
}

/**
 * Swaps the template for another, keeping the timing and place. Words the person changed carry over field by
 * field; untouched fields take the new template's own words, and so do its font and colours.
 */
export function swapTemplate(clipId: string, id: string): void {
  const def = templateById(id);
  if (!def) return;
  edit((p) => {
    const c = clipById(p, clipId);
    if (!c?.textTemplate || c.textTemplate.id === id) return false;
    const old = templateById(c.textTemplate.id);
    const texts = def.fields.map((f, i) => {
      const mine = c.textTemplate!.texts[i];
      return mine !== undefined && mine !== old?.fields[i]?.text ? mine : f.text;
    });
    const sameLook = old && c.text!.font === old.font && c.text!.color === old.color && c.textTemplate.accent === old.accent;
    c.textTemplate = { id, texts, accent: sameLook ? def.accent : c.textTemplate.accent };
    if (sameLook) c.text = { ...c.text!, font: def.font, color: def.color };
    c.name = def.name;
    sync(c);
  });
}
