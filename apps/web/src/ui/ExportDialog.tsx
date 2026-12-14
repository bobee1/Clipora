import { useEffect, useRef, useState } from 'react';
import { projectDuration, shortDuration } from '@clipora/core';
import { editor } from '../state/editor';
import { player } from '../engine/player';
import { Cancelled, canExport, exportProject, exportSize, type EncodeResult } from '../export/encode';
import { saveFile } from '../platform/downloads';
import { IconClose, IconExport } from './icons';

const RESOLUTIONS = [
  { label: '720p', short: 720 },
  { label: '1080p', short: 1080 },
  { label: '2K', short: 1440 },
  { label: '4K', short: 2160 },
];
const FRAME_RATES = [24, 25, 30, 50, 60];

type Phase =
  | { kind: 'settings' }
  | { kind: 'working'; stage: string; progress: number }
  | { kind: 'done'; result: EncodeResult; url: string; seconds: number; filename: string }
  | { kind: 'error'; message: string };

function safeName(name: string): string {
  return (name.trim() || 'Clipora video').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80);
}
function sizeText(bytes: number): string {
  return bytes > 1e6 ? (bytes / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1e3)) + ' KB';
}

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const project = editor.get().project;
  const [name, setName] = useState(project.name);
  const [res, setRes] = useState(1080);
  const [fps, setFps] = useState(project.fps);
  const [phase, setPhase] = useState<Phase>({ kind: 'settings' });
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const cancelled = useRef(false);
  const [w, h] = exportSize(project, res);
  const duration = projectDuration(project);
  const supported = canExport();

  useEffect(() => {
    player.pause();
    return () => {
      cancelled.current = true;
    };
  }, []);
  useEffect(() => {
    if (phase.kind !== 'done') return;
    return () => URL.revokeObjectURL(phase.url);
  }, [phase]);

  const start = async () => {
    cancelled.current = false;
    setSaveNote(null);
    setPhase({ kind: 'working', stage: 'Getting ready', progress: 0 });
    const t0 = performance.now();
    let stage = 'Getting ready';
    try {
      const result = await exportProject(editor.get().project, {
        width: w,
        height: h,
        fps,
        onStage: (s) => {
          stage = s;
          setPhase({ kind: 'working', stage: s, progress: 0 });
        },
        onProgress: (f) => setPhase({ kind: 'working', stage, progress: f }),
        isCancelled: () => cancelled.current,
      });
      setPhase({
        kind: 'done',
        result,
        url: URL.createObjectURL(result.blob),
        seconds: (performance.now() - t0) / 1000,
        filename: safeName(name) + '.mp4',
      });
    } catch (e) {
      if (e instanceof Cancelled || cancelled.current) setPhase({ kind: 'settings' });
      else setPhase({ kind: 'error', message: (e as Error).message || String(e) });
    }
  };

  const save = async () => {
    if (phase.kind !== 'done') return;
    const r = await saveFile(phase.filename, phase.result.blob);
    setSaveNote(
      r === 'saved' || r === 'downloaded'
        ? `Saved ${phase.filename}.`
        : r === 'declined'
          ? 'Saving was cancelled.'
          : r === 'busy'
            ? 'Another save is still open. Finish it, then try again.'
            : 'This page could not save the file. Right-click the video above and choose "Save video as".',
    );
  };

  const close = () => {
    cancelled.current = true;
    onClose();
  };

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && phase.kind !== 'working' && close()}>
      <div className="modal" role="dialog" aria-labelledby="ex-title" aria-modal="true">
        <div className="modal-head">
          <h3 id="ex-title">Export</h3>
          <button className="icon-btn" aria-label="Close" onClick={close}>
            <IconClose />
          </button>
        </div>
        <div className="modal-body">
          {phase.kind === 'settings' && (
            <>
              {!supported && (
                <div className="note" style={{ marginTop: 0, marginBottom: 12 }}>
                  This browser can't make video files. Open Clipora in a recent Chrome or Edge to export.
                </div>
              )}
              <div>
                <label className="field">
                  <span>Name</span>
                  <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
                </label>
                <div className="field">
                  <span>Resolution</span>
                  <div className="seg" role="radiogroup" aria-label="Resolution">
                    {RESOLUTIONS.map((r) => (
                      <button key={r.short} role="radio" aria-checked={res === r.short} className={res === r.short ? 'on' : ''} onClick={() => setRes(r.short)}>
                        {r.label}
                      </button>
                    ))}
                  </div>
                </div>
                <div className="field">
                  <span>Frame rate</span>
                  <div className="seg" role="radiogroup" aria-label="Frame rate">
                    {FRAME_RATES.map((f) => (
                      <button key={f} role="radio" aria-checked={fps === f} className={fps === f ? 'on' : ''} onClick={() => setFps(f)}>
                        {f}
                      </button>
                    ))}
                  </div>
                </div>
              </div>
              <p className="muted" style={{ fontSize: 12, margin: '12px 0 0' }}>
                MP4 · {w}×{h} · {fps} fps · {shortDuration(duration)}. Rendering happens on this device; nothing is uploaded.
              </p>
              <div className="modal-actions">
                <button className="btn" onClick={close}>
                  Cancel
                </button>
                <button className="btn primary" disabled={!supported || duration <= 0} onClick={() => void start()}>
                  <IconExport size={16} /> Export
                </button>
              </div>
            </>
          )}
          {phase.kind === 'working' && (
            <>
              <p style={{ margin: '8px 0 0' }}>
                {phase.stage}… {Math.round(phase.progress * 100)}%
              </p>
              <div className="progress" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(phase.progress * 100)}>
                <div style={{ width: `${phase.progress * 100}%` }} />
              </div>
              <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                Keep this tab open until it finishes.
              </p>
              <div className="modal-actions">
                <button className="btn" onClick={() => (cancelled.current = true)}>
                  Cancel export
                </button>
              </div>
            </>
          )}
          {phase.kind === 'done' && (
            <>
              <video className="export-preview" src={phase.url} controls playsInline />
              <p className="muted" style={{ fontSize: 12, margin: 0 }}>
                {phase.filename} · {sizeText(phase.result.blob.size)} · made in {phase.seconds.toFixed(0)} s · {phase.result.video}
                {phase.result.audio ? ` + ${phase.result.audio}` : ''}
              </p>
              {phase.result.silent && (
                <div className="note">This browser couldn't encode sound, so the file has no audio. Chrome or Edge on a computer can.</div>
              )}
              {saveNote && <div className="note">{saveNote}</div>}
              <div className="modal-actions">
                <button className="btn" onClick={() => setPhase({ kind: 'settings' })}>
                  Change settings
                </button>
                <button className="btn primary" onClick={() => void save()}>
                  Save video
                </button>
              </div>
            </>
          )}
          {phase.kind === 'error' && (
            <>
              <div className="note" style={{ color: 'var(--danger, #ff6b6b)' }}>
                Export stopped: {phase.message}
              </div>
              <div className="modal-actions">
                <button className="btn" onClick={close}>
                  Close
                </button>
                <button className="btn primary" onClick={() => setPhase({ kind: 'settings' })}>
                  Try again
                </button>
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
