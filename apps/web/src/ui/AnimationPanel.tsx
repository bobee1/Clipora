import { useEffect, useRef, useState } from 'react';
import {
  DEFAULT_ANIM_SECONDS,
  NEUTRAL,
  animById,
  animationsFor,
  clipById,
  inOutSeconds,
  setAnimation,
  type AnimDef,
  type AnimKind,
  type Clip,
} from '@clipora/core';
import { edit, editor } from '../state/editor';
import { player } from '../engine/player';
import { SliderField } from './controls';

const KIND_LABEL: Record<AnimKind, string> = { in: 'In', out: 'Out', combo: 'Combo', loop: 'Loop' };

/** Plays the stretch of the clip a slot covers, so a choice can be seen at once. */
function previewSlot(c: Clip, kind: AnimKind) {
  const io = inOutSeconds(c);
  const end = c.start + c.duration;
  if (kind === 'in') player.playRange(c.start, c.start + Math.max(0.2, io.in) + 0.25);
  else if (kind === 'out') player.playRange(Math.max(c.start, end - io.out - 0.25), end - 1e-3);
  else if (kind === 'loop') player.playRange(c.start, Math.min(end - 1e-3, c.start + Math.max(1.5, (c.anim?.loop?.duration ?? 1) * 2)));
  else player.playRange(c.start, end - 1e-3);
}

/** A tile whose little card moves the way the preset does while the pointer is over it. */
function Tile({ def, on, label, onPick, text }: { def: AnimDef | null; on: boolean; label: string; onPick: () => void; text: boolean }) {
  const ref = useRef<HTMLSpanElement>(null);
  const anim = useRef<Animation | null>(null);
  const start = () => {
    if (!def || !ref.current || typeof ref.current.animate !== 'function') return;
    const frames: Keyframe[] = [];
    const steps = 24;
    for (let i = 0; i <= steps; i++) {
      const p = i / steps;
      const s = { ...NEUTRAL, ...def.at(p) };
      frames.push({
        offset: p,
        transform: `translate(${(s.dx * 34).toFixed(2)}px, ${(s.dy * 22).toFixed(2)}px) rotate(${s.rotation.toFixed(1)}deg) scale(${Math.max(0, s.scale).toFixed(3)})`,
        opacity: String(Math.max(0, Math.min(1, s.opacity))),
        filter: `blur(${(s.blur / 12).toFixed(2)}px)`,
        clipPath: `inset(0 ${((1 - Math.min(s.wipe, s.reveal)) * 100).toFixed(1)}% 0 0)`,
      });
    }
    anim.current?.cancel();
    anim.current = ref.current.animate(frames, { duration: def.kind === 'loop' ? 1200 : 900, iterations: Infinity, endDelay: def.kind === 'loop' ? 0 : 350 });
  };
  const stop = () => {
    anim.current?.cancel();
    anim.current = null;
  };
  useEffect(() => stop, []);
  return (
    <button
      type="button"
      className={'anim-tile' + (on ? ' on' : '')}
      aria-pressed={on}
      aria-label={label}
      title={def?.name ?? 'None'}
      onClick={onPick}
      onPointerEnter={start}
      onPointerLeave={stop}
      onFocus={start}
      onBlur={stop}
    >
      <span className="anim-stage">
        {def ? (
          <span ref={ref} className={'anim-card' + (text ? ' text' : '')}>
            {text ? 'Aa' : ''}
          </span>
        ) : (
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" strokeWidth="1.7" aria-hidden="true">
            <circle cx="12" cy="12" r="8" />
            <path d="M6.5 17.5l11-11" />
          </svg>
        )}
      </span>
      <span className="anim-name">{def?.name ?? 'None'}</span>
    </button>
  );
}

export function AnimationSection({ c }: { c: Clip }) {
  const text = c.kind === 'text';
  const kinds: AnimKind[] = text || c.kind === 'sticker' ? ['in', 'out', 'loop'] : ['in', 'out', 'combo'];
  const [kind, setKind] = useState<AnimKind>('in');
  const cur = c.anim?.[kind];
  const defs = animationsFor(kind, c.kind);

  const pick = (def: AnimDef | null) => {
    const prev = c.anim?.[kind];
    const duration =
      kind === 'combo' ? 0 : prev?.duration ?? Math.min(DEFAULT_ANIM_SECONDS[kind], kind === 'loop' ? 10 : Math.max(0.1, c.duration / 2));
    edit((d) => {
      const cc = clipById(d, c.id);
      if (cc) setAnimation(cc, kind, def ? { id: def.id, duration } : null);
    });
    if (def) {
      const after = clipById(editor.get().project, c.id);
      if (after) previewSlot(after, kind);
    }
  };

  const durMax = kind === 'loop' ? 5 : Math.max(0.1, Math.min(10, c.duration));
  const others = (k: AnimKind) => c.anim?.[k] && animById(c.anim[k]!.id);
  return (
    <div className="insp-section anim-section">
      <div className="seg anim-kinds" role="tablist" aria-label="Animation type">
        {kinds.map((k) => (
          <button key={k} type="button" role="tab" aria-selected={kind === k} className={kind === k ? 'on' : ''} onClick={() => setKind(k)}>
            {KIND_LABEL[k]}
            {others(k) && <span className="anim-dot" aria-label="set" />}
          </button>
        ))}
      </div>
      {kind === 'combo' && (c.anim?.in || c.anim?.out) && <p className="kf-hint">A combo replaces the in and out animations.</p>}
      {(kind === 'in' || kind === 'out') && c.anim?.combo && <p className="kf-hint">Choosing one here removes the combo.</p>}
      <div className="anim-grid">
        <Tile def={null} on={!cur} label={`${KIND_LABEL[kind]} animation: None`} onPick={() => pick(null)} text={text} />
        {defs.map((def) => (
          <Tile key={def.id} def={def} on={cur?.id === def.id} label={`${KIND_LABEL[kind]} animation: ${def.name}`} onPick={() => pick(def)} text={text} />
        ))}
      </div>
      {cur && kind !== 'combo' && (
        <SliderField
          label={kind === 'loop' ? 'Cycle length' : 'Duration'}
          value={Math.min(cur.duration, durMax)}
          min={0.1}
          max={durMax}
          step={0.1}
          decimals={1}
          suffix="s"
          apply={(d, v) => {
            const cc = clipById(d, c.id);
            if (cc?.anim?.[kind]) cc.anim[kind] = { ...cc.anim[kind]!, duration: v };
          }}
        />
      )}
      {cur && kind === 'combo' && <p className="kf-hint">Runs for the whole clip.</p>}
    </div>
  );
}
