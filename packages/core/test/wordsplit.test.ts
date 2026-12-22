import { describe, expect, it } from 'vitest';
import { tidyTranslation, dubCaptionCues, groupWords, hasNoSpaceScript, joinWords, joinsWithoutSpace, noSpaceWords, segmenterLocale, spreadLine, textWidth, textWords, wordSegments } from '../src';

describe('words without spaces (step 127)', () => {
  it('knows the scripts written without spaces', () => {
    expect(hasNoSpaceScript('我们今天去公园')).toBe(true);
    expect(hasNoSpaceScript('สวัสดีครับ')).toBe(true);
    expect(hasNoSpaceScript('こんにちは')).toBe(true);
    expect(hasNoSpaceScript('안녕하세요 여러분')).toBe(false);
    expect(hasNoSpaceScript('Hello there')).toBe(false);
    expect(segmenterLocale('สวัสดี')).toBe('th');
    expect(segmenterLocale('こんにちは世界')).toBe('ja');
    expect(segmenterLocale('你好世界')).toBe('zh');
  });

  it('measures Thai marks as no width and Chinese characters as two', () => {
    expect(textWidth('สวัสดี')).toBe(4); // ส ว ส ด, with the vowel and tone marks on them
    expect(textWidth('你好')).toBe(4);
    expect(textWidth('ok')).toBe(2);
  });

  it('finds the words of Chinese and Thai text, and gives the text back whole', () => {
    for (const t of ['我们今天去公园玩。', 'วันนี้อากาศดีมาก เราไปเที่ยวกัน']) {
      const segs = wordSegments(t);
      expect(segs.map((s) => s.text).join('')).toBe(t);
      expect(segs.filter((s) => s.word).length).toBeGreaterThan(2);
      const ws = noSpaceWords(t);
      expect(ws.join('')).toBe(t);
      expect(ws.length).toBeGreaterThan(2);
    }
  });

  it('joins Chinese and Thai words from the speech model with no spaces', () => {
    expect(joinsWithoutSpace('我们', '今天')).toBe(true);
    expect(joinsWithoutSpace('我们', 'OK')).toBe(false);
    expect(joinWords(['我们', '今天', '去', '公园', '。'])).toBe('我们今天去公园。');
    expect(joinWords(['วันนี้', 'อากาศ', 'ดี'])).toBe('วันนี้อากาศดี');
    expect(joinWords(['Hello', 'world', '.'])).toBe('Hello world.');
  });

  it('groups Chinese words into lines by width', () => {
    const chars = '我们今天去公园玩然后一起吃饭看电影最后回家休息';
    const words = [...chars].map((w, i) => ({ w, t0: i * 0.1, t1: i * 0.1 + 0.08 }));
    const cues = groupWords(words, { maxChars: 32, maxDuration: 30, pause: 5 });
    expect(cues.length).toBe(2);
    expect(cues.every((c) => textWidth(c.text) <= 32 && !/\s/.test(c.text))).toBe(true);
    expect(cues.map((c) => c.text).join('')).toBe(chars);
  });

  it('times a translated Chinese or Thai line word by word', () => {
    const ws = spreadLine('我们今天去公园玩。', 0, 3);
    expect(ws.length).toBeGreaterThan(2);
    expect(ws.map((w) => w.w).join('')).toBe('我们今天去公园玩。');
    expect(ws[ws.length - 1]!.t1).toBeLessThanOrEqual(3);
    expect(spreadLine('Hello my friend', 0, 3).map((w) => w.w)).toEqual(['Hello', 'my', 'friend']);
  });

  it('cuts a long Chinese or Thai dub line into pieces between words', () => {
    const zh = '所以，我的美国同胞们，不要问你的国家能为你做什么，而要问你能为你的国家做什么。';
    const zc = dubCaptionCues([{ text: zh, start: 0, end: 8 }]);
    expect(zc.map((c) => c.text).join('')).toBe(zh);
    expect(zc.length).toBeGreaterThan(1);
    expect(zc.every((c) => textWidth(c.text) <= 42 && !/^[，。]/.test(c.text))).toBe(true);
    const th = 'ดังนั้นเพื่อนชาวอเมริกันของฉัน อย่าถามว่าประเทศของคุณจะทำอะไรให้คุณได้บ้าง ให้ถามว่าคุณจะทำอะไรให้ประเทศของคุณได้บ้าง';
    const tc = dubCaptionCues([{ text: th, start: 0, end: 8 }]);
    expect(tc.map((c) => c.text).join('').replace(/\s/g, '')).toBe(th.replace(/\s/g, ''));
    expect(tc.length).toBeGreaterThan(1);
    expect(tc.every((c) => textWidth(c.text) <= 42)).toBe(true);
  });

  it('tidies a Chinese translation: no spaces between characters, a full-width comma', () => {
    expect(tidyTranslation('你好,我的朋友。 我的朋友。')).toBe('你好，我的朋友。我的朋友。');
    expect(tidyTranslation('สวัสดีเพื่อน นี่คือวันที่ดี')).toBe('สวัสดีเพื่อน นี่คือวันที่ดี');
    expect(tidyTranslation('Hello , my  friend .')).toBe('Hello, my friend.');
  });

  it('finds the words of a Chinese line for word captions and key words', () => {
    const ws = textWords('我们今天去公园');
    expect(ws.length).toBeGreaterThan(2);
    expect(ws.map((w) => w.w).join('')).toBe('我们今天去公园');
    expect(ws.every((w) => '我们今天去公园'.slice(w.start, w.end) === w.w)).toBe(true);
    expect(textWords('Hello my friend').map((w) => w.w)).toEqual(['Hello', 'my', 'friend']);
  });
});
