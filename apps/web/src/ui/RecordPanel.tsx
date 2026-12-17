import { useEffect, useRef, useState } from 'react';
import { promptOffset, type BubbleCorner, type RecordSource } from '@clipora/core';
import { cancelRecording, liveCanvas, setRecordSettings, startRecording, stopRecording, useRecorder } from '../state/recordActions';
import { PlainSlider } from './controls';
import { Switch } from './MotionPanel';

const SOURCES: { id: RecordSource; label: string; hint: string }[] = [
  { id: 'screen', label: 'Screen', hint: 'A screen, a window or a browser tab' },
  { id: 'camera', label: 'Camera', hint: 'Your camera, full frame' },
  { id: 'both', label: 'Screen and camera', hint: 'Your screen with your camera in a round bubble' },
];
const CORNERS: { id: BubbleCorner; label: string }[] = [
  { id: 'br', label: 'Bottom right' },
  { id: 'bl', label: 'Bottom left' },
  { id: 'tr', label: 'Top right' },
  { id: 'tl', label: 'Top left' },
];

/** The Record section of the Media panel. */
export function RecordPanel() {
  const source = useRecorder((s) => s.source);
  const mic = useRecorder((s) => s.mic);
  const corner = useRecorder((s) => s.corner);
  const prompt = useRecorder((s) => s.prompt);
  const speed = useRecorder((s) => s.speed);
  const size = useRecorder((s) => s.size);
  const phase = useRecorder((s) => s.phase);
  const can = typeof navigator !== 'undefined' && !!navigator.mediaDevices?.getUserMedia;
  return (
    <div data-testid="record-panel">
      <div className="subhead">Record</div>
      <div className="rec-sources" role="radiogroup" aria-label="What to record">
        {SOURCES.map((s) => (
          <button
            key={s.id}
            role="radio"
            aria-checked={source === s.id}
            className={'rec-source' + (source === s.id ? ' on' : '')}
            title={s.hint}
            onClick={() => setRecordSettings({ source: s.id })}
          >
            {s.label}
          </button>
        ))}
      </div>
      <p className="muted" style={{ fontSize: 12, margin: '6px 0 8px' }}>
        {SOURCES.find((s) => s.id === source)!.hint}.
      </p>
      <div className="field switch-field"><span>Microphone</span><Switch on={mic} label="Microphone" onClick={() => setRecordSettings({ mic: !mic })} /></div>
      {source === 'both' && (
        <label className="field">
          <span>Camera bubble</span>
          <select aria-label="Camera bubble corner" value={corner} onChange={(e) => setRecordSettings({ corner: e.target.value as BubbleCorner })}>
            {CORNERS.map((c) => (
              <option key={c.id} value={c.id}>
                {c.label}
              </option>
            ))}
          </select>
        </label>
      )}
      <div className="subhead">Teleprompter</div>
      <textarea
        className="rec-prompt-text"
        aria-label="Teleprompter text"
        placeholder="Type or paste what you want to say. It scrolls above the recording and is never in the video."
        rows={5}
        value={prompt}
        onChange={(e) => setRecordSettings({ prompt: e.target.value })}
      />
      <PlainSlider label="Scroll speed" value={speed} min={1} max={10} step={1} show={(v) => String(v)} set={(v) => setRecordSettings({ speed: v })} />
      <PlainSlider label="Text size" value={size} min={20} max={72} step={2} show={(v) => `${v}`} set={(v) => setRecordSettings({ size: v })} />
      <button className="btn primary rec-go" data-testid="rec-start" disabled={!can || phase !== 'idle'} onClick={() => void startRecording()}>
        <span className="rec-go-dot" aria-hidden="true" /> Start recording
      </button>
      <p className="muted" style={{ fontSize: 12 }}>
        {can ? 'The recording goes on the timeline at the playhead when you stop.' : 'This browser can’t record.'}
      </p>
    </div>
  );
}

const clock = (s: number) => `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(Math.floor(s % 60)).padStart(2, '0')}`;

function Teleprompter({ text, speed, size, running, elapsed }: { text: string; speed: number; size: number; running: boolean; elapsed: number }) {
  const inner = useRef<HTMLDivElement>(null);
  const [off, setOff] = useState(0);
  const base = useRef({ t: elapsed, at: performance.now() });
  base.current = { t: elapsed, at: performance.now() };
  useEffect(() => {
    if (!running) {
      setOff(0);
      return;
    }
    let raf = 0;
    const step = () => {
      const t = base.current.t + (performance.now() - base.current.at) / 1000;
      const el = inner.current;
      const room = el ? el.scrollHeight - size * 1.4 : 0;
      setOff(promptOffset(t, speed, size, room));
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [running, speed, size]);
  return (
    <div className="rec-prompt" data-testid="rec-prompt" aria-label="Teleprompter">
      <div ref={inner} className="rec-prompt-inner" data-offset={Math.round(off)} style={{ fontSize: size, transform: `translateY(${-off}px)` }}>
        {text}
      </div>
      <div className="rec-prompt-line" aria-hidden="true" />
    </div>
  );
}

/** The recording window: the live picture, the teleprompter, the countdown and Stop. */
export function RecordWindow() {
  const phase = useRecorder((s) => s.phase);
  const count = useRecorder((s) => s.count);
  const elapsed = useRecorder((s) => s.elapsed);
  const level = useRecorder((s) => s.level);
  const sound = useRecorder((s) => s.sound);
  const prompt = useRecorder((s) => s.prompt);
  const speed = useRecorder((s) => s.speed);
  const size = useRecorder((s) => s.size);
  const w = useRecorder((s) => s.width);
  const h = useRecorder((s) => s.height);
  const holder = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const el = holder.current;
    if (!el || !liveCanvas || phase === 'idle' || phase === 'starting') return;
    if (liveCanvas.parentElement !== el) {
      el.innerHTML = '';
      liveCanvas.setAttribute('aria-label', 'What is being recorded');
      el.appendChild(liveCanvas);
    }
  }, [phase, w, h]);
  useEffect(() => {
    if (phase === 'idle') return;
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        cancelRecording();
      } else if ((e.key === ' ' || e.key === 'Enter') && !(e.target instanceof HTMLTextAreaElement)) {
        e.preventDefault();
        e.stopPropagation();
        void stopRecording();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, [phase]);
  if (phase === 'idle') return null;
  return (
    <div className="rec-window" data-testid="recorder" role="dialog" aria-label="Recording">
      {prompt.trim() && phase !== 'starting' && <Teleprompter text={prompt} speed={speed} size={size} running={phase === 'recording'} elapsed={elapsed} />}
      <div className="rec-stage">
        {phase === 'starting' ? (
          <div className="rec-wait">Waiting for you to choose what to share…</div>
        ) : (
          <div className="rec-live" ref={holder} style={{ aspectRatio: w && h ? `${w} / ${h}` : undefined }} />
        )}
        {phase === 'countdown' && (
          <div className="vo-count" aria-live="assertive">
            {count}
          </div>
        )}
      </div>
      <div className="rec-bar">
        <span className={'vo-dot' + (phase === 'recording' ? ' on' : '')} aria-hidden="true" />
        <span className="vo-time" data-testid="rec-time">
          {phase === 'saving' ? 'Saving' : clock(elapsed)}
        </span>
        {sound ? (
          <span className="vo-meter" aria-label="Sound level">
            <span style={{ width: `${Math.round(level * 100)}%` }} />
          </span>
        ) : (
          phase !== 'starting' && <span className="muted">No sound</span>
        )}
        <button className="btn" data-testid="rec-cancel" onClick={cancelRecording}>
          Cancel
        </button>
        <button className="btn primary" data-testid="rec-stop" disabled={phase === 'saving' || phase === 'starting'} onClick={() => void stopRecording()}>
          {phase === 'countdown' ? 'Stop' : 'Stop and keep'}
        </button>
      </div>
    </div>
  );
}
