import { describe, expect, it } from 'vitest';
import { captionClips, createClip, createProject, guessLanguage, newTrack, tidyTranslation, translatedCues, translationRoute, captionLanguage } from '../src';

function project() {
  const p = createProject();
  const t = newTrack('overlay');
  p.tracks.push(t);
  const add = (text: string, start: number, duration: number, words = true) => {
    const c = createClip('text', { text: { content: text }, start, duration });
    c.trackId = t.id;
    c.caption = { group: 'g', source: 'auto' };
    if (words) c.caption.words = text.split(' ').map((w, i) => ({ w, t0: i * 0.4, t1: i * 0.4 + 0.3 }));
    p.clips.push(c);
  };
  add('hello there friend', 1, 2);
  add('see you soon', 4, 1.5);
  return p;
}

describe('translationRoute', () => {
  it('uses a direct model when there is one', () => {
    expect(translationRoute('en', 'es')).toEqual(['en-es']);
    expect(translationRoute('fr', 'de')).toEqual(['fr-de']);
    expect(translationRoute('ja', 'en')).toEqual(['ja-en']);
  });
  it('goes through English otherwise', () => {
    expect(translationRoute('ja', 'es')).toEqual(['ja-en', 'en-es']);
    expect(translationRoute('ko', 'fr')).toEqual(['ko-en', 'en-fr']);
  });
  it('says when it cannot', () => {
    expect(translationRoute('en', 'ja')).toBeNull();
    expect(translationRoute('ro', 'en')).toBeNull();
    expect(translationRoute('es', 'es')).toEqual([]);
  });
});

describe('guessLanguage', () => {
  it('reads the script', () => {
    expect(guessLanguage('今日はいい天気ですね')).toBe('ja');
    expect(guessLanguage('你好，我们今天开始')).toBe('zh');
    expect(guessLanguage('안녕하세요 여러분')).toBe('ko');
    expect(guessLanguage('Привет, как дела')).toBe('ru');
    expect(guessLanguage('Привіт, як справи? Їжак')).toBe('uk');
    expect(guessLanguage('مرحبا بكم')).toBe('ar');
  });
  it('tells common Latin-letter languages apart by their small words', () => {
    expect(guessLanguage('this is the plan and we start today')).toBe('en');
    expect(guessLanguage('el plan es muy bueno para todos')).toBe('es');
    expect(guessLanguage('nous allons voir les amis et la famille')).toBe('fr');
    expect(guessLanguage('das ist nicht gut und ich weiß es')).toBe('de');
    expect(guessLanguage('xyz')).toBe('en');
  });
});

describe('translatedCues', () => {
  it('keeps each line\'s times and spreads word times over the new words', () => {
    const p = project();
    const cues = translatedCues(p, 'g', ['hola amigo', 'hasta pronto']);
    expect(cues.map((c) => [c.start, c.end, c.text])).toEqual([
      [1, 3, 'hola amigo'],
      [4, 5.5, 'hasta pronto'],
    ]);
    expect(cues[0]!.words!.map((w) => w.w)).toEqual(['hola', 'amigo']);
    expect(cues[0]!.words![0]!.t0).toBeCloseTo(1);
    expect(cues[0]!.words![1]!.t1).toBeLessThanOrEqual(3);
  });
  it('gives no word times to lines that had none, and keeps a line with no translation', () => {
    const p = project();
    for (const c of captionClips(p, 'g')) delete c.caption!.words;
    const cues = translatedCues(p, 'g', ['hola']);
    expect(cues[0]!.words).toBeUndefined();
    expect(cues[1]!.text).toBe('see you soon');
  });
  it('captionLanguage uses the mark, or guesses', () => {
    const p = project();
    expect(captionLanguage(p, 'g')).toBe('en');
    captionClips(p, 'g')[0]!.caption!.lang = 'es';
    expect(captionLanguage(p, 'g')).toBe('es');
  });
  it('tidyTranslation makes one clean line', () => {
    expect(tidyTranslation('  Hola ,\n amigo !  ')).toBe('Hola, amigo!');
  });
});
