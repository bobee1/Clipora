import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  advancePrompt,
  nudgePrompt,
  promptClock,
  promptLines,
  promptScroll,
  promptSeconds,
  promptWords,
  promptWpm,
  VoiceGate,
  type BubbleCorner,
  type PromptLine,
  type RecordSource,
} from '@clipora/core';
import { useEditor } from '../state/editor';
import {
  adoptLegacyScript,
  beginScript,
  closeRehearse,
  endScript,
  openRehearse,
  prompter,
  promptBigger,
  promptFaster,
  resetPrompter,
  scriptFromFile,
  setScript,
  togglePromptPause,
  typeScript,
  usePrompter,
} from '../state/promptActions';
import { cancelRecording, liveCanvas, recorder, setRecordSettings, startRecording, stopRecording, useRecorder } from '../state/recordActions';
import { isNativeApp } from '../platform/nativeApp';
import { PlainSlider } from './controls';
import { Switch } from './MotionPanel';

const ALL_SOURCES: { id: RecordSource; label: string; hint: string }[] = [
  { id: 'screen', label: 'Screen', hint: 'A screen, a window or a browser tab' },
  { id: 'camera', label: 'Camera', hint: 'Your camera, full frame' },
  { id: 'both', label: 'Screen and camera', hint: 'Your screen with your camera in a round bubble' },
];
// the phone apps' web views can't record the screen, so they record the camera only (steps 140 and 142)
const SOURCES = ALL_SOURCES.filter((s) => !isNativeApp() || s.id === 'camera');
const CORNERS: { id: BubbleCorner; label: string }[] = [
  { id: 'br', label: 'Bottom right' },
  { id: 'bl', label: 'Bottom left' },
  { id: 'tr', label: 'Top right' },
  { id: 'tl', label: 'Top left' },
];

/** The Record section of the Media panel. */
export function RecordPanel() {
  const source = useRecorder((s) => s.source);
  const shown = isNativeApp() ? 'camera' : source;
  const mic = useRecorder((s) => s.mic);
  const corner = useRecorder((s) => s.corner);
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
            aria-checked={shown === s.id}
            className={'rec-source' + (shown === s.id ? ' on' : '')}
            title={s.hint}
            onClick={() => setRecordSettings({ source: s.id })}
          >
            {s.label}
          </button>
        ))}
      </div>
      <p className="muted" style={{ fontSize: 12, margin: '6px 0 8px' }}>
        {(SOURCES.find((s) => s.id === shown) ?? SOURCES[0]!).hint}.
      </p>
      <div className="field switch-field"><span>Microphone</span><Switch on={mic} label="Microphone" onClick={() => setRecordSettings({ mic: !mic })} /></div>
      {shown === 'both' && (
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
      <ScriptPart mic={mic} />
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

/** The teleprompter part of the Record section: the script, its pace and how it shows. */
function ScriptPart({ mic }: { mic: boolean }) {
  const script = useEditor((s) => s.project.prompt ?? '');
  const speed = useRecorder((s) => s.speed);
  const size = useRecorder((s) => s.size);
  const mirror = useRecorder((s) => s.mirror);
  const voice = useRecorder((s) => s.voice);
  const file = useRef<HTMLInputElement>(null);
  useEffect(() => adoptLegacyScript(), []);
  const words = useMemo(() => promptWords(script).length, [script]);
  return (
    <>
      <div className="subhead">Teleprompter</div>
      <textarea
        className="rec-prompt-text"
        aria-label="Teleprompter text"
        placeholder="Type or paste what you want to say. It scrolls above the recording and is never in the video."
        rows={6}
        value={script}
        onFocus={beginScript}
        onChange={(e) => typeScript(e.target.value)}
        onBlur={endScript}
      />
      <div className="rec-prompt-row">
        <span className="muted" data-testid="prompt-info">
          {words ? `${words} ${words === 1 ? 'word' : 'words'} · about ${promptClock(promptSeconds(script, speed))} to read` : 'No script yet'}
        </span>
        <button className="btn small" onClick={() => file.current?.click()} title="Use a .txt file as the script">
          Open text file
        </button>
        {script && (
          <button className="btn small" onClick={() => setScript('')}>
            Clear
          </button>
        )}
        <input
          ref={file}
          type="file"
          accept=".txt,.md,text/plain"
          aria-label="Script file"
          hidden
          onChange={(e) => {
            const f = e.target.files?.[0];
            e.target.value = '';
            if (f) void scriptFromFile(f);
          }}
        />
      </div>
      <PlainSlider label="Scroll speed" value={speed} min={1} max={10} step={1} show={(v) => `${promptWpm(v)} words a minute`} set={(v) => setRecordSettings({ speed: v })} />
      <PlainSlider label="Text size" value={size} min={20} max={72} step={2} show={(v) => `${v}`} set={(v) => setRecordSettings({ size: v })} />
      <div className="field switch-field" title="Flips the text left to right, for a teleprompter mirror in front of the camera">
        <span>Mirror text</span>
        <Switch on={mirror} label="Mirror text" onClick={() => setRecordSettings({ mirror: !mirror })} />
      </div>
      <div className="field switch-field" title={mic ? 'The script waits while you are quiet and moves on when you speak' : 'Turn on the microphone to use this'}>
        <span>Pause when I stop talking</span>
        <Switch on={voice && mic} label="Pause when I stop talking" disabled={!mic} onClick={() => setRecordSettings({ voice: !voice })} />
      </div>
      <button className="btn rec-rehearse" data-testid="prompt-rehearse-open" disabled={!script.trim()} onClick={openRehearse}>
        Rehearse
      </button>
    </>
  );
}

/** Splits the script into words (wrapped so their lines can be measured) and the spaces and line breaks between them. */
function scriptParts(text: string): { word: boolean; t: string }[] {
  return text.split(/(\s+)/).filter((t) => t.length).map((t) => ({ word: !/^\s+$/.test(t), t }));
}

/**
 * The script scrolling past the reading line. It moves at the chosen words a minute while `running`, holds while
 * paused, and with `voice` only while the microphone hears speech. P pauses, the up and down arrows step a line,
 * the left and right arrows change the speed.
 */
function Teleprompter({ text, running, voice }: { text: string; running: boolean; voice: boolean }) {
  const speed = useRecorder((s) => s.speed);
  const size = useRecorder((s) => s.size);
  const mirror = useRecorder((s) => s.mirror);
  const paused = usePrompter((s) => s.paused);
  const hearing = usePrompter((s) => s.hearing);
  const pos = usePrompter((s) => s.pos);
  const inner = useRef<HTMLDivElement>(null);
  const lines = useRef<PromptLine[]>([]);
  const parts = useMemo(() => scriptParts(text), [text]);
  const total = useMemo(() => parts.filter((p) => p.word).length, [parts]);
  const live = useRef({ pos: 0, speed, running, paused, voice, total });
  live.current = { ...live.current, speed, running, paused, voice, total };

  const place = () => {
    const el = inner.current;
    if (!el) return;
    const y = promptScroll(live.current.pos, lines.current);
    el.style.transform = `translateY(${-y}px)${mirror ? ' scaleX(-1)' : ''}`;
    el.dataset.offset = String(Math.round(y));
  };
  useLayoutEffect(() => {
    const measure = () => {
      const el = inner.current;
      if (!el) return;
      const tops = Array.from(el.querySelectorAll<HTMLElement>('.pw'), (w) => w.offsetTop);
      lines.current = promptLines(tops, size * 1.4);
      place();
    };
    measure();
    const ro = new ResizeObserver(measure);
    if (inner.current) ro.observe(inner.current);
    return () => ro.disconnect();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [parts, size, mirror]);
  useEffect(() => {
    live.current.pos = Math.min(live.current.pos, total);
  }, [total]);
  useEffect(() => {
    const gate = new VoiceGate();
    let gen = prompter.get().gen;
    let last = performance.now();
    let told = 0;
    let raf = 0;
    const step = (now: number) => {
      const dt = Math.min(0.25, (now - last) / 1000);
      last = now;
      const c = live.current;
      if (prompter.get().gen !== gen) {
        gen = prompter.get().gen;
        c.pos = 0;
        gate.reset();
      }
      let moving = c.running && !c.paused;
      let heard = false;
      if (moving && c.voice) {
        heard = gate.update(recorder.get().level, dt);
        moving = heard;
      }
      if (moving) c.pos = advancePrompt(c.pos, dt, c.speed, c.total);
      place();
      if (now - told > 100) {
        told = now;
        const st = prompter.get();
        if (Math.abs(st.pos - c.pos) > 0.01 || st.hearing !== heard) prompter.set({ pos: c.pos, hearing: heard });
      }
      raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mirror]);
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      const k = e.key;
      if (k === 'p' || k === 'P') togglePromptPause();
      else if (k === 'ArrowUp' || k === 'ArrowDown') {
        live.current.pos = nudgePrompt(live.current.pos, k === 'ArrowUp' ? -1 : 1, lines.current, live.current.total);
        prompter.set({ pos: live.current.pos });
        place();
      } else if (k === 'ArrowLeft' || k === 'ArrowRight') promptFaster(k === 'ArrowLeft' ? -1 : 1);
      else return;
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const done = total > 0 && pos >= total;
  const state = !running ? 'Starts when recording starts' : done ? 'End of the script' : paused ? 'Paused' : voice && !hearing ? 'Waiting for you to speak' : 'Scrolling';
  return (
    <div className="rec-prompt-wrap">
      <div className="rec-prompt" data-testid="rec-prompt" aria-label="Teleprompter" style={{ ['--band' as string]: `${size * 1.4}px` }}>
        <div
          ref={inner}
          className="rec-prompt-inner"
          data-offset="0"
          data-pos={pos.toFixed(2)}
          data-mirror={mirror ? 'true' : 'false'}
          style={{ fontSize: size }}
        >
          {parts.map((p, i) => (p.word ? <span key={i} className="pw">{p.t}</span> : p.t))}
        </div>
        <div className="rec-prompt-fade" aria-hidden="true" />
        <div className="rec-prompt-line" aria-hidden="true" />
      </div>
      <div className="rec-prompt-bar" role="toolbar" aria-label="Teleprompter controls">
        <button className="btn small" data-testid="prompt-pause" onClick={togglePromptPause} title="Pause or go on (P)">
          {paused ? 'Go on' : 'Pause'}
        </button>
        <button className="btn small" aria-label="Slower" title="Slower (left arrow)" disabled={speed <= 1} onClick={() => promptFaster(-1)}>
          −
        </button>
        <span className="rec-prompt-wpm" data-testid="prompt-wpm">
          {promptWpm(speed)} words a minute
        </span>
        <button className="btn small" aria-label="Faster" title="Faster (right arrow)" disabled={speed >= 10} onClick={() => promptFaster(1)}>
          +
        </button>
        <button className="btn small" aria-label="Smaller text" disabled={size <= 20} onClick={() => promptBigger(-4)}>
          A−
        </button>
        <button className="btn small" aria-label="Bigger text" disabled={size >= 72} onClick={() => promptBigger(4)}>
          A+
        </button>
        <button className={'btn small' + (mirror ? ' on' : '')} aria-pressed={mirror} onClick={() => setRecordSettings({ mirror: !mirror })} title="Flip the text for a mirror rig">
          Mirror
        </button>
        <span className="muted rec-prompt-state" data-testid="prompt-state">
          {state}
        </span>
      </div>
    </div>
  );
}

/** Practising the script: the teleprompter alone, scrolling as it would while recording, with nothing recorded. */
function RehearseWindow({ text }: { text: string }) {
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        closeRehearse();
      } else if (e.key === ' ') {
        e.preventDefault();
        e.stopPropagation();
        togglePromptPause();
      }
    };
    window.addEventListener('keydown', key, true);
    return () => window.removeEventListener('keydown', key, true);
  }, []);
  return (
    <div className="rec-window rec-rehearse-window" data-testid="prompt-rehearse" role="dialog" aria-label="Rehearse the script">
      <div className="rec-rehearse-head">
        <strong>Rehearse</strong>
        <span className="muted">Nothing is recorded. Space pauses, the arrows step a line or change the speed.</span>
      </div>
      {text.trim() ? <Teleprompter text={text} running voice={false} /> : <div className="rec-wait">There's no script yet.</div>}
      <div className="rec-bar">
        <button className="btn" onClick={resetPrompter}>
          Start again
        </button>
        <button className="btn primary" data-testid="prompt-rehearse-close" onClick={closeRehearse}>
          Done
        </button>
      </div>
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
  const prompt = useEditor((s) => s.project.prompt ?? '');
  const voice = useRecorder((s) => s.voice && s.mic && s.sound);
  const rehearse = usePrompter((s) => s.rehearse);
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
    if (phase === 'countdown') resetPrompter();
  }, [phase]);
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
  if (phase === 'idle') return rehearse ? <RehearseWindow text={prompt} /> : null;
  return (
    <div className="rec-window" data-testid="recorder" role="dialog" aria-label="Recording">
      {prompt.trim() && phase !== 'starting' && <Teleprompter text={prompt} running={phase === 'recording'} voice={voice} />}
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
