import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Project } from '@clipora/core';
import { beginGesture, edit, endGesture, gestureUpdate } from '../state/editor';
import { useBrand } from '../state/brandActions';

export function Field({ label, children }: { label: string; children: ReactNode }) {
  return (
    <label className="field">
      <span>{label}</span>
      {children}
    </label>
  );
}

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step?: number;
  /** Turns the stored value into what the number box shows, and back. */
  toDisplay?: (v: number) => number;
  fromDisplay?: (v: number) => number;
  suffix?: string;
  decimals?: number;
  apply: (draft: Project, v: number) => void;
  disabled?: boolean;
  /** Shows a keyframe button for this value. */
  keyframe?: KeyframeControl;
  /** A fuller name for screen readers when the visible label is shared with another slider. */
  ariaLabel?: string;
}

export interface KeyframeControl {
  /** A key sits at the playhead. */
  on: boolean;
  /** The value has keys somewhere, so edits make or move keys. */
  animated: boolean;
  /** The playhead is outside the clip, so no key can be added. */
  disabled?: boolean;
  toggle: () => void;
}

/** The diamond button that adds or removes a keyframe at the playhead. */
export function KeyButton({ k, label }: { k: KeyframeControl; label: string }) {
  const title = k.disabled
    ? 'Move the playhead over this clip to add a keyframe'
    : k.on
      ? `Remove the ${label} keyframe here`
      : `Add a ${label} keyframe here`;
  return (
    <button
      type="button"
      className={'kf-btn' + (k.on ? ' on' : k.animated ? ' animated' : '')}
      aria-label={title}
      aria-pressed={k.on}
      title={title}
      disabled={k.disabled}
      onClick={k.toggle}
    >
      <svg viewBox="0 0 12 12" width="12" height="12" aria-hidden="true">
        <path d="M6 1 L11 6 L6 11 L1 6 Z" />
      </svg>
    </button>
  );
}

/**
 * A slider with a number box. Dragging makes a single undo step; typing a number and pressing Enter makes one too.
 */
export function SliderField(props: SliderProps) {
  const { label, value, min, max, step = 0.01, apply, disabled } = props;
  const toD = props.toDisplay ?? ((v: number) => v);
  const fromD = props.fromDisplay ?? ((v: number) => v);
  const dec = props.decimals ?? 0;
  const [text, setText] = useState(toD(value).toFixed(dec));
  const focused = useRef(false);
  useEffect(() => {
    if (!focused.current) setText(toD(value).toFixed(dec));
  }, [value, dec]); // eslint-disable-line react-hooks/exhaustive-deps
  const fill = ((Math.min(max, Math.max(min, value)) - min) / (max - min)) * 100;
  const commitText = () => {
    const n = parseFloat(text);
    if (!isFinite(n)) {
      setText(toD(value).toFixed(dec));
      return;
    }
    const v = Math.min(max, Math.max(min, fromD(n)));
    edit((d) => apply(d, v));
  };
  return (
    <div className="field">
      <span>{label}</span>
      <div className={'slider-row' + (props.keyframe ? ' with-kf' : '')}>
        <input
          type="range"
          aria-label={props.ariaLabel ?? label}
          min={min}
          max={max}
          step={step}
          value={value}
          disabled={disabled}
          style={{ ['--fill' as string]: fill + '%' }}
          onPointerDown={() => beginGesture()}
          onKeyDown={(e) => {
            if (e.key.startsWith('Arrow') || e.key === 'Home' || e.key === 'End' || e.key.startsWith('Page')) beginGesture();
          }}
          onChange={(e) => {
            const v = parseFloat(e.target.value);
            gestureUpdate((d) => apply(d, v));
          }}
          onPointerUp={() => endGesture()}
          onKeyUp={() => endGesture()}
          onBlur={() => endGesture()}
        />
        <div style={{ position: 'relative' }}>
          <input
            className="num"
            aria-label={(props.ariaLabel ?? label) + ' value'}
            value={text}
            disabled={disabled}
            onFocus={(e) => {
              focused.current = true;
              e.target.select();
            }}
            onChange={(e) => setText(e.target.value)}
            onBlur={() => {
              focused.current = false;
              commitText();
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
              if (e.key === 'Escape') {
                setText(toD(value).toFixed(dec));
                (e.target as HTMLInputElement).blur();
              }
            }}
            style={props.suffix ? { paddingRight: 18 } : undefined}
          />
          {props.suffix && (
            <span className="muted" style={{ position: 'absolute', right: 6, top: 5, fontSize: 11, pointerEvents: 'none' }}>
              {props.suffix}
            </span>
          )}
        </div>
        {props.keyframe && <KeyButton k={props.keyframe} label={label.toLowerCase()} />}
      </div>
    </div>
  );
}

export function ColorField({ label, value, apply }: { label: string; value: string; apply: (d: Project, v: string) => void }) {
  return (
    <div className="field">
      <span>{label}</span>
      <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        <span className="swatch" style={{ background: value }}>
          <input
            type="color"
            aria-label={label}
            value={value}
            onPointerDown={() => beginGesture()}
            onInput={(e) => {
              const v = (e.target as HTMLInputElement).value;
              gestureUpdate((d) => apply(d, v));
            }}
            onChange={() => endGesture()}
            onBlur={() => endGesture()}
          />
        </span>
        <span className="muted" style={{ font: '11px var(--mono)' }}>
          {value.toUpperCase()}
        </span>
        <BrandSwatches label={label} pick={(c) => edit((d) => apply(d, c))} />
      </div>
    </div>
  );
}

/** Closes a popup menu on outside click or Escape. */
export function usePopup(open: boolean, close: () => void) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: PointerEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) close();
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && close();
    setTimeout(() => window.addEventListener('pointerdown', onDown), 0);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open, close]);
  return ref;
}

export function RatioShape({ w, h, size = 18 }: { w: number; h: number; size?: number }) {
  const k = size / Math.max(w, h);
  return <span className="ratio-shape" style={{ width: Math.max(6, w * k), height: Math.max(6, h * k) }} />;
}

/** A slider for a setting that isn't part of the project (no undo): label, range and a read-out. */
export function PlainSlider(props: {
  label: string;
  ariaLabel?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  show: (v: number) => string;
  set: (v: number) => void;
}) {
  const { label, value, min, max, step, show, set } = props;
  return (
    <div className="field">
      <span>{label}</span>
      <div className="slider-row">
        <input
          type="range"
          aria-label={props.ariaLabel ?? label}
          min={min}
          max={max}
          step={step}
          value={value}
          style={{ ['--fill' as string]: ((value - min) / (max - min)) * 100 + '%' }}
          onChange={(e) => set(parseFloat(e.target.value))}
        />
        <span className="plain-readout">{show(value)}</span>
      </div>
    </div>
  );
}

/** The brand colours beside a colour picker: one click puts the colour in (one undo step). */
export function BrandSwatches({ label, pick }: { label: string; pick: (c: string) => void }) {
  const colors = useBrand((s) => s.kit.colors);
  if (!colors.length) return null;
  return (
    <span className="brand-dots" role="group" aria-label={`Brand colours for ${label}`}>
      {colors.slice(0, 8).map((c) => (
        <button key={c} className="brand-dot" style={{ background: c }} aria-label={`${label}: brand colour ${c}`} title={c.toUpperCase()} onClick={() => pick(c)} />
      ))}
    </span>
  );
}
