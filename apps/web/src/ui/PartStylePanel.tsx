import { useEffect, useMemo, useState } from 'react';
import { clipById, rangeLook, SPAN_SCALE_MAX, SPAN_SCALE_MIN, styleRange, textWords, type Clip, type Project, type SpanPatch } from '@clipora/core';
import { edit } from '../state/editor';
import { ColorField, SliderField } from './controls';

/** Joins chosen words that sit next to each other into one stretch, so the space between them is styled too. */
function rangesOf(words: { start: number; end: number }[], picked: Set<number>): [number, number][] {
  const out: [number, number][] = [];
  words.forEach((w, i) => {
    if (!picked.has(i)) return;
    const prev = out[out.length - 1];
    if (prev && picked.has(i - 1)) prev[1] = w.end;
    else out.push([w.start, w.end]);
  });
  return out;
}

/**
 * Style part of a text: tap words to choose them, then give them their own colour, size, bold, italic or
 * underline. Words next to each other are styled as one stretch.
 */
export function PartStyleSection({ c }: { c: Clip }) {
  const s = c.text!;
  const words = useMemo(() => textWords(s.content), [s.content]);
  const [picked, setPicked] = useState<Set<number>>(new Set());
  // A changed text has new words, so the choice starts again.
  useEffect(() => setPicked(new Set()), [s.content, c.id]);
  const ranges = rangesOf(words, picked);
  const some = ranges.length > 0;
  const shared = (() => {
    if (!some) return {};
    const looks = ranges.map(([a, b]) => rangeLook(s, a, b));
    const out: ReturnType<typeof rangeLook> = {};
    for (const k of ['color', 'scale', 'bold', 'italic', 'underline'] as const) {
      const v = looks[0]![k];
      if (v !== undefined && looks.every((l) => l[k] === v)) (out as Record<string, unknown>)[k] = v;
    }
    return out;
  })();
  const applyTo = (d: Project, patch: SpanPatch) => {
    const cc = clipById(d, c.id);
    if (!cc?.text) return;
    let spans = cc.text.spans;
    for (const [a, b] of ranges) spans = styleRange({ content: cc.text.content, spans }, a, b, patch);
    cc.text = { ...cc.text, spans };
    if (!cc.text.spans?.length) delete cc.text.spans;
  };
  const look = (w: { start: number; end: number }) => rangeLook(s, w.start, w.end);
  const toggle = (k: 'bold' | 'italic' | 'underline', label: string) => {
    const on = shared[k] ?? s[k];
    return (
      <button
        type="button"
        className={'retouch-look' + (on ? ' on' : '')}
        aria-pressed={!!on}
        disabled={!some}
        data-part={k}
        onClick={() => edit((d) => applyTo(d, { [k]: !on }))}
      >
        {label}
      </button>
    );
  };
  return (
    <div className="insp-section" data-testid="part-style">
      <h4>Style part of the text</h4>
      {s.curve !== 0 && <p className="kf-hint">Curved text is drawn in one style; the styled words show once its curve is back at 0.</p>}
      <div className="kw-words" role="group" aria-label="Words to style">
        {words.map((w, i) => {
          const l = look(w);
          return (
            <button
              key={i + ':' + w.start}
              type="button"
              className={'kw-word' + (picked.has(i) ? ' on' : '')}
              aria-pressed={picked.has(i)}
              data-word={i}
              style={{ color: l.color, fontWeight: l.bold ? 700 : undefined, fontStyle: l.italic ? 'italic' : undefined, textDecoration: l.underline ? 'underline' : undefined }}
              onClick={(e) => {
                const next = new Set(picked);
                // Shift chooses every word from the last one chosen to this one.
                const last = [...picked].pop();
                if (e.shiftKey && last !== undefined) for (let j = Math.min(last, i); j <= Math.max(last, i); j++) next.add(j);
                else if (next.has(i)) next.delete(i);
                else next.add(i);
                setPicked(next);
              }}
            >
              {w.w}
            </button>
          );
        })}
      </div>
      <div className="btn-row" style={{ marginTop: 6 }}>
        <button className="btn small" onClick={() => setPicked(new Set(words.map((_, i) => i)))} disabled={!words.length}>
          Choose all
        </button>
        <button className="btn small" onClick={() => setPicked(new Set())} disabled={!some}>
          Clear choice
        </button>
      </div>
      {some ? (
        <>
          <ColorField label="Word colour" value={shared.color ?? s.color} apply={(d, v) => applyTo(d, { color: v })} />
          <SliderField
            label="Word size"
            value={shared.scale ?? 1}
            min={SPAN_SCALE_MIN}
            max={SPAN_SCALE_MAX}
            step={0.05}
            suffix="%"
            toDisplay={(v) => Math.round(v * 100)}
            fromDisplay={(x) => x / 100}
            apply={(d, v) => applyTo(d, { scale: v })}
          />
          <div className="retouch-looks" role="group" aria-label="Word style">
            {toggle('bold', 'Bold')}
            {toggle('italic', 'Italic')}
            {toggle('underline', 'Underline')}
          </div>
          <div className="btn-row" style={{ marginTop: 6 }}>
            <button className="btn small" onClick={() => edit((d) => applyTo(d, { color: null, scale: null, bold: null, italic: null, underline: null }))}>
              Back to the text's style
            </button>
          </div>
        </>
      ) : (
        <p className="kf-hint">Tap words to choose them, or Shift-tap to choose a run of words.</p>
      )}
    </div>
  );
}
