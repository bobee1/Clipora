import { useEffect, useRef, useState } from 'react';
import { meterFraction, meterLabel, meterZone, METER_TICKS, peakOf, quietChannel, stepChannel, type MeterChannel } from '@clipora/core';
import { player } from '../engine/player';
import { editor } from '../state/editor';

const KEY = 'clipora.meters';

export function metersShown(): boolean {
  try {
    return localStorage.getItem(KEY) !== 'off';
  } catch {
    return true;
  }
}

export function setMetersShown(on: boolean): void {
  try {
    localStorage.setItem(KEY, on ? 'on' : 'off');
  } catch {
    /* kept for this visit only */
  }
  shownListeners.forEach((f) => f(on));
}
const shownListeners = new Set<(on: boolean) => void>();

export function useMetersShown(): boolean {
  const [on, setOn] = useState(metersShown);
  useEffect(() => {
    shownListeners.add(setOn);
    return () => void shownListeners.delete(setOn);
  }, []);
  return on;
}

/** The meters' current reading, left and right; kept here so the test hooks can read it. */
export const meterReading: { channels: [MeterChannel, MeterChannel] } = { channels: [quietChannel(), quietChannel()] };

/** Clears the red too-loud marks. */
export function clearClipMarks(): void {
  meterReading.channels = meterReading.channels.map((c) => ({ ...c, clipped: false })) as [MeterChannel, MeterChannel];
}

/**
 * Two level meters beside the preview, left and right. The bar shows how loud the sound is, a line holds the highest
 * point for a moment, the number under them is the highest point held, and a red mark at the top lights when the
 * sound reaches full scale and stays until clicked.
 */
export function SoundMeters() {
  const bars = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const holds = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const lamp = useRef<HTMLButtonElement>(null);
  const readout = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = 0;
    let last = performance.now();
    const frame = () => {
      const now = performance.now();
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const s = editor.get().playing ? player.meterSamples() : null;
      meterReading.channels = meterReading.channels.map((c, i) => stepChannel(c, s ? peakOf(s[i]!) : 0, now / 1000, dt)) as [MeterChannel, MeterChannel];
      const ch = meterReading.channels;
      for (let i = 0; i < 2; i++) {
        const b = bars[i]!.current;
        const h = holds[i]!.current;
        if (b) b.style.transform = `scaleY(${1 - meterFraction(ch[i]!.level)})`;
        if (h) {
          const f = meterFraction(ch[i]!.hold);
          h.style.bottom = `${f * 100}%`;
          h.style.opacity = f > 0 ? '1' : '0';
          h.dataset.zone = meterZone(ch[i]!.hold);
        }
      }
      const top = Math.max(ch[0].hold, ch[1].hold);
      if (readout.current) {
        const text = meterLabel(top);
        if (readout.current.textContent !== text) readout.current.textContent = text;
        readout.current.dataset.zone = meterZone(top);
      }
      if (lamp.current) {
        const clipped = ch[0].clipped || ch[1].clipped;
        lamp.current.classList.toggle('on', clipped);
        lamp.current.setAttribute('aria-pressed', String(clipped));
      }
      raf = requestAnimationFrame(frame);
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="meters" role="group" aria-label="Sound level meters" data-testid="meters">
      <button
        ref={lamp}
        type="button"
        className="meter-lamp"
        aria-label="Too loud mark"
        aria-pressed="false"
        title="Lights red when the sound reaches full scale, where the export would distort. Click to clear."
        onClick={clearClipMarks}
      />
      <div className="meter-body">
        <div className="meter-ticks" aria-hidden="true">
          {METER_TICKS.map((t) => (
            <span key={t} style={{ bottom: `${meterFraction(t + 1e-9) * 100}%` }}>
              {t}
            </span>
          ))}
        </div>
        {(['L', 'R'] as const).map((n, i) => (
          <div key={n} className="meter-col" data-channel={n} title={n === 'L' ? 'Left' : 'Right'}>
            <div className="meter-fill" />
            <div className="meter-cover" ref={bars[i]} />
            <div className="meter-hold" ref={holds[i]} />
          </div>
        ))}
      </div>
      <div className="meter-names" aria-hidden="true">
        <span>L</span>
        <span>R</span>
      </div>
      <span className="meter-readout" ref={readout} aria-label="Highest level in decibels" title="Highest level held, in decibels below full scale">
        -∞
      </span>
    </div>
  );
}
