import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Project } from '@clipora/core';
import { beginGesture, edit, endGesture, gestureUpdate } from '../state/editor';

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
      <div className="slider-row">
        <input
          type="range"
          aria-label={label}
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
            aria-label={label + ' value'}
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
