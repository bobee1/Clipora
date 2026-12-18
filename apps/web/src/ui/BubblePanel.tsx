import { applyBubble, BUBBLES, bubbleBox, bubbleDef, bubblePath, clipById, type BubbleId, type Clip, type Project, type TextBubble } from '@clipora/core';
import { edit } from '../state/editor';
import { styleTargets } from '../state/captionActions';
import { ColorField, SliderField } from './controls';

/** A small drawing of a bubble shape, made from the same outline the video uses. */
function BubbleIcon({ id }: { id: BubbleId }) {
  const g = bubbleBox(id, 34, 12, 12);
  const p = bubblePath(id, g.bw, g.bh, g.tail);
  const d = bubbleDef(id)!;
  const pad = 2;
  return (
    <svg viewBox={`${-pad} ${-pad} ${g.bw + pad * 2} ${g.bh + g.tail + pad * 2}`} width="56" height="34" aria-hidden="true">
      <path d={p.body} fill={d.fill} stroke={d.line > 0 ? d.stroke : 'none'} strokeWidth={1.4} strokeDasharray={d.dash ? '3 2' : undefined} strokeLinejoin="round" />
      {p.extra && <path d={p.extra} fill={d.fill} stroke={d.line > 0 ? d.stroke : 'none'} strokeWidth={1.4} opacity={id === 'note' ? 0.7 : 1} />}
      <rect x={g.bw / 2 - 8} y={g.bh / 2 - 1.5} width="16" height="3" rx="1.5" fill={d.ink} opacity="0.75" />
    </svg>
  );
}

/** Bubble: a speech bubble, label or note shape behind the text, in the text's own tab row. */
export function BubbleSection({ c }: { c: Clip }) {
  const s = c.text!;
  const b = s.bubble ?? null;
  const def = bubbleDef(b?.id);
  // A caption's look reaches its whole set, as with the other text settings.
  const change = (fn: (x: Clip) => void) => (d: Project) => {
    const cc = clipById(d, c.id);
    if (!cc?.text) return false;
    for (const x of styleTargets(d, cc)) {
      x.text = { ...x.text! };
      fn(x);
    }
  };
  const pick = (id: BubbleId | null) => edit(change((x) => applyBubble(x.text!, id)));
  const field =
    <K extends keyof TextBubble>(key: K) =>
    (d: Project, v: TextBubble[K]) =>
      change((x) => {
        if (x.text!.bubble) x.text!.bubble = { ...x.text!.bubble, [key]: v };
      })(d);
  return (
    <div className="insp-section" data-testid="bubble">
      <h4>
        <span className="h4-title">Bubble</span>
        {b && (
          <button className="reset" onClick={() => pick(null)} aria-label="Remove bubble">
            Remove
          </button>
        )}
      </h4>
      <div className="bubble-grid" role="group" aria-label="Bubble shape">
        <button className={'bubble-tile' + (!b ? ' on' : '')} aria-pressed={!b} data-bubble="none" onClick={() => pick(null)}>
          <span className="bubble-none" aria-hidden="true">⊘</span>
          <span className="bubble-name">None</span>
        </button>
        {BUBBLES.map((x) => (
          <button key={x.id} className={'bubble-tile' + (b?.id === x.id ? ' on' : '')} aria-pressed={b?.id === x.id} data-bubble={x.id} onClick={() => pick(x.id)}>
            <BubbleIcon id={x.id} />
            <span className="bubble-name">{x.label}</span>
          </button>
        ))}
      </div>
      {b && def && (
        <div className="bubble-props">
          <ColorField label="Bubble fill" value={b.fill} apply={field('fill')} />
          <ColorField label="Bubble outline" value={b.stroke} apply={field('stroke')} />
          <SliderField label="Outline width" value={b.line} min={0} max={12} step={0.5} decimals={1} apply={field('line')} />
          {def.tail > 0 && (
            <label className="check-row">
              <input type="checkbox" checked={!!b.flip} onChange={(e) => edit((d) => field('flip')(d, e.target.checked || undefined))} />
              Tail on the right
            </label>
          )}
          <p className="muted bubble-hint">The bubble grows with the text. Text colour, size and font are in the Text tab.</p>
        </div>
      )}
    </div>
  );
}
