import { describe, expect, it } from 'vitest';
import { captionClips, createClip, createProject, guessLanguage, newTrack, tidyTranslation, translatedCues, translationRoute, translationSteps, usesM2M, M2M_MODEL, ROMANCE_MODEL, TRANSLATE_LANGUAGES, captionLanguage } from '../src';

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

describe('translationSteps (step 126)', () => {
  it('keeps the single-pair models where they exist', () => {
    expect(translationSteps('en', 'es')).toEqual([{ model: 'Xenova/opus-mt-en-es' }]);
    expect(translationSteps('ja', 'es')).toEqual([{ model: 'Xenova/opus-mt-ja-en' }, { model: 'Xenova/opus-mt-en-es' }]);
    expect(translationSteps('es', 'es')).toEqual([]);
    expect(usesM2M(translationSteps('en', 'es'))).toBe(false);
  });

  it('writes Portuguese from English with the Romance model', () => {
    expect(translationSteps('en', 'pt')).toEqual([{ model: ROMANCE_MODEL, prefix: '>>pt_br<< ' }]);
  });

  it('uses M2M-100 for every other pair, told both languages', () => {
    expect(translationSteps('en', 'ja')).toEqual([{ model: M2M_MODEL, prefix: '<<m2m:en:ja>> ' }]);
    expect(translationSteps('ro', 'en')).toEqual([{ model: M2M_MODEL, prefix: '<<m2m:ro:en>> ' }]);
    expect(translationSteps('pt', 'ko')).toEqual([{ model: M2M_MODEL, prefix: '<<m2m:pt:ko>> ' }]);
    expect(usesM2M(translationSteps('en', 'pl'))).toBe(true);
    expect(translationSteps('en', 'xx')).toBeNull();
  });

  it('reaches every language from every other', () => {
    const ids = TRANSLATE_LANGUAGES.map((l) => l.id);
    expect(ids.length).toBe(34);
    for (const a of ids) for (const b of ids) expect(translationSteps(a, b), `${a}-${b}`).not.toBeNull();
    for (const id of ['pt', 'bg', 'hr', 'el', 'et', 'lv', 'lt', 'sk', 'sl']) expect(ids).toContain(id);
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
