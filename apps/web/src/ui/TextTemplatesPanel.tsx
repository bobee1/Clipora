import { useEffect, useMemo, useRef, useState } from 'react';
import { clipById, type Clip } from '@clipora/core';
import { drawTemplate, TEMPLATE_CATEGORIES, TEMPLATES, templateById, type TemplateCategory, type TemplateDef } from '../texttemplates/library';
import { addTextTemplate, setTemplateAccentIn, setTemplateText, swapTemplate } from '../state/textTemplateActions';
import { edit } from '../state/editor';
import { TEXT_FONTS } from '../fonts';
import { ColorField, Field } from './controls';
import { endDrag, startDrag } from './dnd';

/** The inner width of an element, kept up to date as it resizes. */
function useWidth<T extends HTMLElement>(fallback: number) {
  const ref = useRef<T>(null);
  const [width, setWidth] = useState(fallback);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const fit = () => setWidth(Math.max(60, Math.floor(el.clientWidth)));
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  return [ref, width] as const;
}

/** When a tile is still, it shows the moment its opening has finished. */
const restTime = (d: TemplateDef) => Math.min(1.8, d.duration * 0.45);

/** A template drawn into a small canvas; it plays while `play` is on. */
export function TemplateCanvas({ def, width, play, texts, font, color, accent }: { def: TemplateDef; width: number; play: boolean; texts?: string[]; font?: string; color?: string; accent?: string }) {
  const ref = useRef<HTMLCanvasElement>(null);
  const height = Math.round((width * 9) / 16);
  useEffect(() => {
    const cv = ref.current;
    if (!cv) return;
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    cv.width = width * dpr;
    cv.height = height * dpr;
    const ctx = cv.getContext('2d')!;
    const k = Math.min((width * 0.92) / def.w, (height * 0.86) / def.h);
    const draw = (t: number) => {
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);
      ctx.translate(width / 2, height / 2);
      drawTemplate(
        ctx,
        def,
        { t, dur: def.duration, texts: texts ?? def.fields.map((f) => f.text), font: font ?? def.font, color: color ?? def.color, accent: accent ?? def.accent },
        def.w * k,
        def.h * k,
      );
    };
    if (!play) {
      const rest = () => draw(restTime(def));
      rest();
      // Fonts may still be loading on the first draw: draw again whenever one arrives
      let live = true;
      void document.fonts.ready.then(() => live && rest());
      document.fonts.addEventListener('loadingdone', rest);
      return () => {
        live = false;
        document.fonts.removeEventListener('loadingdone', rest);
      };
    }
    let raf = 0;
    const t0 = performance.now();
    const loop = () => {
      draw(((performance.now() - t0) / 1000) % (def.duration + 0.4));
      raf = requestAnimationFrame(loop);
    };
    loop();
    return () => cancelAnimationFrame(raf);
  }, [def, width, height, play, texts, font, color, accent]);
  return <canvas ref={ref} style={{ width, height, display: 'block' }} aria-hidden="true" />;
}

function TemplateTile({ def }: { def: TemplateDef }) {
  const [hover, setHover] = useState(false);
  const [ref, width] = useWidth<HTMLButtonElement>(120);
  return (
    <button
      ref={ref}
      type="button"
      className="tt-tile"
      data-template={def.id}
      aria-label={`Add text template: ${def.name}`}
      title={`${def.name}: click to add at the playhead, or drag onto the timeline`}
      draggable
      onDragStart={(e) => startDrag(e, { type: 'textTemplate', id: def.id })}
      onDragEnd={endDrag}
      onClick={() => addTextTemplate(def.id)}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => setHover(false)}
      onFocus={() => setHover(true)}
      onBlur={() => setHover(false)}
    >
      <TemplateCanvas def={def} width={width} play={hover} />
      <span className="tt-name">{def.name}</span>
    </button>
  );
}

/** Text panel: the text template library, by group, with search. */
export function TextTemplates() {
  const [cat, setCat] = useState<TemplateCategory | 'all'>('all');
  const [q, setQ] = useState('');
  const list = useMemo(() => {
    const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
    return TEMPLATES.filter((d) => {
      if (words.length) {
        const hay = `${d.name} ${d.category} ${d.tags}`.toLowerCase();
        return words.every((w) => hay.includes(w));
      }
      return cat === 'all' || d.category === cat;
    });
  }, [cat, q]);
  return (
    <div data-testid="text-templates">
      <input
        className="input sticker-search"
        type="search"
        placeholder="Search templates"
        aria-label="Search text templates"
        value={q}
        onChange={(e) => setQ(e.target.value)}
        onKeyDown={(e) => e.key === 'Escape' && setQ('')}
      />
      <div className="chips" role="group" aria-label="Template groups">
        {(['all', ...TEMPLATE_CATEGORIES] as const).map((c) => (
          <button key={c} type="button" className={'chip' + (cat === c && !q ? ' on' : '')} aria-pressed={cat === c && !q} onClick={() => (setCat(c), setQ(''))}>
            {c === 'all' ? 'All' : c}
          </button>
        ))}
      </div>
      {list.length ? (
        <div className="tt-grid">
          {list.map((d) => (
            <TemplateTile key={d.id} def={d} />
          ))}
        </div>
      ) : (
        <p className="muted">No templates match.</p>
      )}
    </div>
  );
}

function TemplateField({ clipId, i, label, value }: { clipId: string; i: number; label: string; value: string }) {
  const [v, setV] = useState(value);
  useEffect(() => setV(value), [value, clipId]);
  return (
    <textarea
      className="input tt-field"
      aria-label={label}
      placeholder={label}
      rows={1}
      value={v}
      onChange={(e) => setV(e.target.value)}
      onBlur={() => v !== value && setTemplateText(clipId, i, v)}
      onKeyDown={(e) => {
        if (e.key === 'Enter' && !e.shiftKey) {
          e.preventDefault();
          (e.target as HTMLTextAreaElement).blur();
        }
      }}
    />
  );
}

/** Inspector: a text template's words, font, colours, and a choice of other templates. */
export function TemplateSection({ c }: { c: Clip }) {
  const tpl = c.textTemplate!;
  const def = templateById(tpl.id);
  const [box, width] = useWidth<HTMLDivElement>(264);
  const fonts = useMemo(() => (TEXT_FONTS.includes(c.text!.font) ? TEXT_FONTS : [c.text!.font, ...TEXT_FONTS]), [c.text]);
  if (!def) return <p className="muted">This template is not in this version of Clipora.</p>;
  const setFont = (font: string) =>
    edit((d) => {
      const cc = clipById(d, c.id);
      if (!cc?.text) return false;
      cc.text = { ...cc.text, font };
    });
  return (
    <>
      <div className="insp-section">
        <h4>{def.name}</h4>
        <div className="tt-preview" ref={box}>
          <TemplateCanvas def={def} width={width} play texts={tpl.texts} font={c.text!.font} color={c.text!.color} accent={tpl.accent} />
        </div>
        {def.fields.map((f, i) => (
          <TemplateField key={i} clipId={c.id} i={i} label={f.label} value={tpl.texts[i] ?? ''} />
        ))}
      </div>
      <div className="insp-section">
        <h4>Style</h4>
        <Field label="Font">
          <select className="input" aria-label="Template font" value={c.text!.font} onChange={(e) => setFont(e.target.value)} style={{ fontFamily: `"${c.text!.font}"` }}>
            {fonts.map((f) => (
              <option key={f} value={f} style={{ fontFamily: `"${f}"` }}>
                {f}
              </option>
            ))}
          </select>
        </Field>
        <ColorField
          label="Text colour"
          value={c.text!.color}
          apply={(d, v) => {
            const cc = clipById(d, c.id);
            if (!cc?.text) return false;
            cc.text = { ...cc.text, color: v };
          }}
        />
        <ColorField label="Accent" value={tpl.accent} apply={(d, v) => setTemplateAccentIn(d, c.id, v)} />
      </div>
      <div className="insp-section">
        <h4>Change template</h4>
        <Field label="Template">
          <select className="input" aria-label="Change template" value={tpl.id} onChange={(e) => swapTemplate(c.id, e.target.value)}>
            {TEMPLATE_CATEGORIES.map((cat) => (
              <optgroup key={cat} label={cat}>
                {TEMPLATES.filter((d) => d.category === cat).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.name}
                  </option>
                ))}
              </optgroup>
            ))}
          </select>
        </Field>
      </div>
    </>
  );
}
