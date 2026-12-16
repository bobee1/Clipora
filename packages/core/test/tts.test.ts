import { describe, expect, it } from 'vitest';
import {
  TTS_VOICES,
  addClip,
  clampTtsSpeed,
  clipSpeechText,
  createClip,
  createProject,
  hasWords,
  speakableTexts,
  speechFor,
  speechPieces,
  speechStale,
  ttsVoice,
} from '../src';

function textClip(content: string, start = 0) {
  const c = createClip('text', { name: 'T', duration: 3 });
  c.text = { ...(c.text ?? ({} as never)), content };
  c.start = start;
  return c;
}

describe('text to speech', () => {
  it('has ten voices with unique ids and names', () => {
    expect(TTS_VOICES).toHaveLength(10);
    expect(new Set(TTS_VOICES.map((v) => v.id)).size).toBe(10);
    expect(new Set(TTS_VOICES.map((v) => v.name)).size).toBe(10);
    expect(ttsVoice('nope').id).toBe('F1');
    expect(clampTtsSpeed(3)).toBe(1.3);
    expect(clampTtsSpeed(0.1)).toBe(0.8);
    expect(clampTtsSpeed(NaN)).toBe(1);
  });

  it('reads line breaks as pauses and keeps the words', () => {
    expect(clipSpeechText(textClip('Hello there\nwelcome back!'))).toBe('Hello there. welcome back!');
    expect(clipSpeechText(textClip('  One,\n\n two  '))).toBe('One, two.');
    const t = textClip('');
    t.textTemplate = { id: 'x', texts: ['Big sale', 'Today only'], accent: '#fff' };
    expect(clipSpeechText(t)).toBe('Big sale. Today only.');
    expect(hasWords('🔥 !!')).toBe(false);
    expect(hasWords('Hi 🔥')).toBe(true);
  });

  it('splits long text at sentences, then commas, then spaces', () => {
    expect(speechPieces('One. Two! Three?')).toEqual(['One. Two! Three?']);
    const s1 = 'a'.repeat(30) + ' sentence one.';
    const pieces = speechPieces(`${s1} ${s1} ${s1}`, 50);
    expect(pieces).toEqual([s1, s1, s1]);
    const long = 'word, '.repeat(30).trim();
    const p2 = speechPieces(long, 40);
    expect(p2.every((p) => p.length <= 40)).toBe(true);
    expect(p2.join(' ').replace(/\s+/g, ' ')).toBe(long);
    const noBreaks = Array.from({ length: 40 }, (_, i) => 'w' + i).join(' ');
    const p3 = speechPieces(noBreaks, 30);
    expect(p3.every((p) => p.length <= 30)).toBe(true);
    expect(p3.join(' ')).toBe(noBreaks);
    expect(speechPieces('  ')).toEqual([]);
    expect(speechPieces('... !!')).toEqual([]);
  });

  it('knows which speech belongs to which text and when it is out of date', () => {
    const p = createProject();
    const a = textClip('First line', 2);
    const b = textClip('🔥', 0);
    addClip(p, a, { at: 2 });
    addClip(p, b, { at: 0 });
    expect(speakableTexts(p).map((c) => c.id)).toEqual([a.id]);
    const sp = createClip('audio', { name: 'Speech', duration: 1 });
    sp.tts = { text: clipSpeechText(a), voice: 'F1', speed: 1, from: a.id };
    addClip(p, sp, { at: 2, toMain: false });
    expect(speechFor(p, a.id)?.id).toBe(sp.id);
    expect(speechStale(p, sp)).toBe(false);
    a.text!.content = 'Changed';
    expect(speechStale(p, sp)).toBe(true);
    p.clips = p.clips.filter((c) => c.id !== a.id);
    expect(speechStale(p, sp)).toBe(false);
  });
});
