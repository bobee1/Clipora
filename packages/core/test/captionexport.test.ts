import { describe, expect, it } from 'vitest';
import { addClip, captionCues, captionSets, captionsSrt, captionsText, captionsVtt, createClip, createProject, defaultText, type Project } from '../src';

/** A project with an English caption set, its Spanish translation, a title and text on a hidden track. */
function project(): Project {
  const p = createProject();
  addClip(p, createClip('image', { duration: 10 }), { at: 0 });
  const line = (at: number, dur: number, text: string, group: string, lang: string, from?: string) => {
    const c = createClip('text', { duration: dur, text: defaultText(text) });
    c.caption = { group, source: 'auto', lang, ...(from ? { from } : {}) };
    addClip(p, c, { at });
    return c;
  };
  line(0.5, 2, 'Hello there & welcome', 'g1', 'en');
  line(3, 1.5, 'This is <not> a tag --> ok', 'g1', 'en');
  line(0.5, 2, 'Hola y bienvenidos', 'g2', 'es', 'g1');
  line(3.1, 1.4, 'Esto es una prueba', 'g2', 'es', 'g1');
  addClip(p, createClip('text', { duration: 2, text: defaultText('My title') }), { at: 6 });
  const hidden = createClip('text', { duration: 1, text: defaultText('Hidden note') });
  addClip(p, hidden, { at: 8 });
  // On a track of its own, hidden.
  const own = { ...p.tracks.find((t) => t.id === hidden.trackId)!, id: 'hiddenTrack', hidden: true };
  p.tracks.push(own);
  hidden.trackId = own.id;
  return p;
}

describe('caption sets', () => {
  it('names each set by its language and pairs a translation with its original', () => {
    const sets = captionSets(project());
    expect(sets.map((s) => [s.group, s.label, s.count, s.partner])).toEqual([
      ['g1', 'English captions', 2, 'g2'],
      ['g2', 'Spanish captions', 2, 'g1'],
    ]);
  });
});

describe('caption files', () => {
  it('one set holds only its own lines', () => {
    const p = project();
    const srt = captionsSrt(p, { group: 'g1' });
    expect(srt).toBe('1\n00:00:00,500 --> 00:00:02,500\nHello there & welcome\n\n2\n00:00:03,000 --> 00:00:04,500\nThis is <not> a tag -> ok\n');
    expect(captionCues(p, { group: 'g2' }).map((c) => c.lines[0])).toEqual(['Hola y bienvenidos', 'Esto es una prueba']);
  });
  it('VTT names the language and escapes what would read as markup', () => {
    const vtt = captionsVtt(project(), { group: 'g1' });
    expect(vtt.startsWith('WEBVTT\nKind: captions\nLanguage: en\n\n')).toBe(true);
    expect(vtt).toContain('Hello there &amp; welcome');
    expect(vtt).toContain('This is &lt;not> a tag -> ok');
  });
  it('both languages go in one file, each translation under the line it overlaps most', () => {
    const p = project();
    const srt = captionsSrt(p, { group: 'g1', second: 'g2' });
    expect(srt).toContain('00:00:00,500 --> 00:00:02,500\nHello there & welcome\nHola y bienvenidos\n');
    expect(srt).toContain('00:00:03,000 --> 00:00:04,500\nThis is <not> a tag -> ok\nEsto es una prueba\n');
    expect(captionsText(p, { group: 'g1', second: 'g2' })).toBe('Hello there & welcome\nHola y bienvenidos\n\nThis is <not> a tag --> ok\nEsto es una prueba\n');
    expect(captionsVtt(p, { group: 'g1', second: 'g2' }).startsWith('WEBVTT\n\n')).toBe(true);
  });
  it('with no set named, every text that shows, without hidden tracks', () => {
    const text = captionsText(project());
    expect(text).toContain('My title');
    expect(text).not.toContain('Hidden note');
    expect(text.split('\n').filter(Boolean).length).toBe(5);
  });
  it('skips empty and zero-length lines and tidies blank lines inside one', () => {
    const p = createProject();
    addClip(p, createClip('image', { duration: 5 }), { at: 0 });
    addClip(p, createClip('text', { duration: 1, text: defaultText('  one \n\n  two ') }), { at: 1 });
    const z = createClip('text', { duration: 1, text: defaultText('gone') });
    addClip(p, z, { at: 3 });
    z.duration = 0;
    expect(captionCues(p)).toEqual([{ start: 1, end: 2, lines: ['one\ntwo'] }]);
  });
});
