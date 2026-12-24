/**
 * Saving captions as subtitle files (SubRip, WebVTT or plain text): from the Export window, or straight from a caption
 * set in the Captions tab. Names files the way video sites expect, with the language before the ending (video.en.srt).
 */
import { captionCues, captionSets, captionsSrt, captionsText, captionsVtt, type CaptionPick, type Project } from '@clipora/core';
import { saveFile, savedWhere } from '../platform/downloads';
import { editor, toast } from './editor';

export type CaptionFormat = 'srt' | 'vtt' | 'txt';

export const CAPTION_FORMATS: { id: CaptionFormat; label: string }[] = [
  { id: 'srt', label: 'SRT' },
  { id: 'vtt', label: 'VTT' },
  { id: 'txt', label: 'TXT' },
];

export function captionBlob(p: Project, pick: CaptionPick, format: CaptionFormat): Blob {
  const text = format === 'srt' ? captionsSrt(p, pick) : format === 'vtt' ? captionsVtt(p, pick) : captionsText(p, pick);
  return new Blob([text], { type: format === 'vtt' ? 'text/vtt' : 'text/plain' });
}

/** The file name for a pick: the project's name, then the language or languages, then the ending. */
export function captionFileName(p: Project, base: string, pick: CaptionPick, format: CaptionFormat): string {
  if (!pick.group) return `${base}.${format}`;
  const sets = captionSets(p);
  const lang = (g?: string) => sets.find((s) => s.group === g)?.lang;
  const langs = [lang(pick.group), pick.second ? lang(pick.second) : undefined].filter(Boolean);
  return `${base}${langs.length ? '.' + langs.join('+') : ''}.${format}`;
}

export function safeFileBase(name: string): string {
  return (name.trim() || 'Clipora video').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80);
}

/** Saves one caption set (with its partner's lines when `both`) from the Captions tab. */
export async function downloadCaptions(group: string, format: CaptionFormat, both: boolean): Promise<string | null> {
  const p = editor.get().project;
  const set = captionSets(p).find((s) => s.group === group);
  if (!set) return null;
  const pick: CaptionPick = { group, second: both && set.partner ? set.partner : undefined };
  const n = captionCues(p, pick).length;
  if (!n) {
    toast('These captions have no lines to save.');
    return null;
  }
  const filename = captionFileName(p, safeFileBase(p.name), pick, format);
  const r = await saveFile(filename, captionBlob(p, pick, format));
  if (r === 'saved' || r === 'downloaded') toast(`Saved ${n} ${n === 1 ? 'caption' : 'captions'} as ${filename}${savedWhere()}`);
  else if (r === 'busy') toast('Too many saves at once. Try again in a moment.');
  else if (r === 'unavailable') toast("Saving files isn't available here right now.");
  return filename;
}
