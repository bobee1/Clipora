import { useEffect, useMemo, useRef, useState } from 'react';
import {
  BITRATE_LEVELS,
  captionCues,
  captionSets,
  type CaptionPick,
  coverTime,
  estimateBytes,
  EXPORT_FRAME_RATES,
  EXPORT_RESOLUTIONS,
  GIF_RESOLUTIONS,
  hasCaptions,
  projectDuration,
  setCover,
  shareNote,
  shortDuration,
  videoBitrate,
  type BitrateLevel,
} from '@clipora/core';
import { edit, editor, getPlayhead, useEditor } from '../state/editor';
import { player } from '../engine/player';
import {
  AUDIO_FORMATS,
  Cancelled,
  canExport,
  encodeAudioFile,
  exportGif,
  exportProject,
  exportSize,
  mixProjectAudio,
  pickVideoCodec,
  probeAudioFormats,
  renderStill,
  VIDEO_CODECS,
  wavFile,
  type AudioFormat,
  type Container,
  type EncodeResult,
  type VideoCodecId,
} from '../export/encode';
import { saveFile, savedWhere } from '../platform/downloads';
import { canShareFiles, shareableFile, shareFiles } from '../platform/share';
import { currentLayout } from '../state/screen';
import { CAPTION_FORMATS, captionBlob, captionFileName, type CaptionFormat } from '../state/captionExport';
import { coverBitmap, renderCover } from '../export/cover';
import { useCoverPicture } from './CoverDialog';
import { coverUi, openCover } from '../state/coverActions';
import { IconClose, IconExport, IconShare } from './icons';

const AUDIO_BPS = 192000;
const GIF_FPS = 10;

/** The choices the export window remembers between visits. */
interface Settings {
  video: boolean;
  res: number;
  level: BitrateLevel;
  customMbps: number;
  codec: VideoCodecId;
  container: Container;
  audio: boolean;
  audioFormat: AudioFormat;
  gif: boolean;
  gifRes: number;
  captions: boolean;
  captionFormat: CaptionFormat;
}
const DEFAULTS: Settings = {
  video: true,
  res: 1080,
  level: 'recommended',
  customMbps: 10,
  codec: 'h264',
  container: 'mp4',
  audio: false,
  audioFormat: 'wav',
  gif: false,
  gifRes: 320,
  captions: false,
  captionFormat: 'srt',
};
const STORE = 'clipora.export';

function loadSettings(): Settings {
  try {
    const raw = JSON.parse(localStorage.getItem(STORE) || '{}') as Partial<Settings>;
    const s = { ...DEFAULTS, ...raw };
    if (!EXPORT_RESOLUTIONS.some((r) => r.short === s.res)) s.res = DEFAULTS.res;
    if (!VIDEO_CODECS.some((c) => c.id === s.codec)) s.codec = DEFAULTS.codec;
    if (!GIF_RESOLUTIONS.some((r) => r.short === s.gifRes)) s.gifRes = DEFAULTS.gifRes;
    return s;
  } catch {
    return { ...DEFAULTS };
  }
}

interface OutFile {
  kind: 'video' | 'audio' | 'gif' | 'captions' | 'cover';
  filename: string;
  blob: Blob;
  url: string;
}

type Phase =
  | { kind: 'settings' }
  | { kind: 'working'; stage: string; progress: number; step: number; steps: number }
  | { kind: 'done'; files: OutFile[]; video: EncodeResult | null; seconds: number }
  | { kind: 'error'; message: string };

function safeName(name: string): string {
  return (name.trim() || 'Clipora video').replace(/[\\/:*?"<>|]+/g, '-').slice(0, 80);
}
function sizeText(bytes: number): string {
  return bytes > 1e6 ? (bytes / 1e6).toFixed(1) + ' MB' : Math.max(1, Math.round(bytes / 1e3)) + ' KB';
}
function mbps(bps: number): string {
  return (bps / 1e6).toFixed(bps < 10e6 ? 1 : 0) + ' Mbps';
}
const KIND_LABEL: Record<OutFile['kind'], string> = {
  video: 'Video',
  audio: 'Sound',
  gif: 'GIF',
  captions: 'Captions',
  cover: 'Cover',
};

/** A section of the export settings with an on/off switch. */
function Part({ title, on, set, disabled, children }: { title: string; on: boolean; set: (v: boolean) => void; disabled?: boolean; children?: React.ReactNode }) {
  return (
    <section className={'export-part' + (on ? ' on' : '')}>
      <h4 className="toggle-head">
        <span className="h4-title">{title}</span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label={'Export ' + title.toLowerCase()}
          disabled={disabled}
          className={'switch' + (on ? ' on' : '')}
          onClick={() => set(!on)}
        >
          <span />
        </button>
      </h4>
      {on && children}
    </section>
  );
}

function Seg<T extends string | number>({
  label,
  value,
  options,
  set,
}: {
  label: string;
  value: T;
  options: { id: T; label: string; disabled?: boolean; title?: string }[];
  set: (v: T) => void;
}) {
  return (
    <div className="field">
      <span>{label}</span>
      <div className="seg" role="radiogroup" aria-label={label}>
        {options.map((o) => (
          <button
            key={String(o.id)}
            role="radio"
            aria-checked={value === o.id}
            className={value === o.id ? 'on' : ''}
            disabled={o.disabled}
            title={o.title}
            onClick={() => set(o.id)}
          >
            {o.label}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The cover picture, with a button that opens the cover editor. */
function Cover() {
  const project = useEditor((s) => s.project);
  const duration = projectDuration(project);
  const url = useCoverPicture(240);
  const c = project.cover;
  const tag = c?.mediaId ? 'Your picture' : shortDuration(coverTime(project));
  return (
    <div className="export-cover">
      <div className="export-cover-pic" style={{ aspectRatio: `${project.width} / ${project.height}` }}>
        {url && <img src={url} alt="Cover" data-testid="export-cover" />}
        <span className="export-cover-tag">
          Cover · {tag}
          {c?.first ? ' · first frame' : ''}
        </span>
      </div>
      <button className="btn" onClick={openCover} disabled={duration <= 0}>
        Edit cover
      </button>
    </div>
  );
}

export function ExportDialog({ onClose }: { onClose: () => void }) {
  const project = editor.get().project;
  const [name, setName] = useState(project.name);
  const [s, setS] = useState<Settings>(loadSettings);
  const [fps, setFps] = useState(project.fps);
  const [phase, setPhase] = useState<Phase>({ kind: 'settings' });
  const [saveNote, setSaveNote] = useState<string | null>(null);
  const [support, setSupport] = useState<Record<number, Record<VideoCodecId, boolean>> | null>(null);
  const [audioSupport, setAudioSupport] = useState<Record<AudioFormat, boolean>>({ wav: true, mp3: true, flac: true, aac: false, opus: false });
  const cancelled = useRef(false);
  const supported = canExport();
  const duration = projectDuration(project);
  const captionsAvailable = hasCaptions(project);
  const sets = useMemo(() => captionSets(project), [project]);
  const [capSet, setCapSet] = useState<string>(() => sets[0]?.group ?? 'all');
  const [capBoth, setCapBoth] = useState(false);
  const capPartner = sets.find((x) => x.group === capSet)?.partner;
  const capPick: CaptionPick = capSet === 'all' ? {} : { group: capSet, second: capBoth && capPartner ? capPartner : undefined };
  const capCount = useMemo(() => (captionsAvailable ? captionCues(project, capPick).length : 0), [project, capSet, capBoth, captionsAvailable]); // eslint-disable-line react-hooks/exhaustive-deps
  const put = (patch: Partial<Settings>) =>
    setS((old) => {
      const next = { ...old, ...patch };
      try {
        localStorage.setItem(STORE, JSON.stringify(next));
      } catch {
        /* private mode */
      }
      return next;
    });

  useEffect(() => {
    player.pause();
    return () => {
      cancelled.current = true;
    };
  }, []);

  // Which codecs work at each size, at this frame rate.
  useEffect(() => {
    let live = true;
    (async () => {
      const out: Record<number, Record<VideoCodecId, boolean>> = {};
      for (const r of EXPORT_RESOLUTIONS) {
        const [w, h] = exportSize(project, r.short);
        out[r.short] = {} as Record<VideoCodecId, boolean>;
        for (const c of VIDEO_CODECS) out[r.short]![c.id] = !!(await pickVideoCodec(c.id, w, h, fps, 4e6));
      }
      const a = await probeAudioFormats();
      if (live) {
        setSupport(out);
        setAudioSupport(a);
      }
    })();
    return () => {
      live = false;
    };
  }, [fps, project]);

  useEffect(() => {
    if (phase.kind !== 'done') return;
    return () => phase.files.forEach((f) => URL.revokeObjectURL(f.url));
  }, [phase]);

  const [w, h] = exportSize(project, s.res);
  const resOk = (short: number) => !support || VIDEO_CODECS.some((c) => support[short]?.[c.id]);
  const codecOk = (id: VideoCodecId) => !support || !!support[s.res]?.[id];
  // The codec actually used: the chosen one, or the first that works here.
  const codec: VideoCodecId = codecOk(s.codec) ? s.codec : (VIDEO_CODECS.find((c) => codecOk(c.id))?.id ?? s.codec);
  const containers = VIDEO_CODECS.find((c) => c.id === codec)!.containers;
  const container: Container = containers.includes(s.container) ? s.container : containers[0]!;
  const bitrate = videoBitrate(s.level, w, h, fps, s.customMbps);
  const audioFormat: AudioFormat = audioSupport[s.audioFormat] ? s.audioFormat : 'wav';
  const [gw, gh] = exportSize(project, s.gifRes);
  const wantCaptions = s.captions && captionsAvailable;
  const nothing = !s.video && !s.audio && !s.gif && !wantCaptions;

  const estimate = useMemo(() => {
    let bytes = 0;
    if (s.video) bytes += estimateBytes(duration, bitrate, AUDIO_BPS);
    // FLAC keeps every sample, at about half of WAV's size for music; the rest are compressed at 192 kbps.
    if (s.audio) bytes += audioFormat === 'wav' ? duration * 48000 * 4 : audioFormat === 'flac' ? duration * 48000 * 4 * 0.55 : estimateBytes(duration, 0, AUDIO_BPS);
    if (s.gif) bytes += gw * gh * duration * GIF_FPS * 0.35;
    return bytes;
  }, [s.video, s.audio, s.gif, duration, bitrate, audioFormat, gw, gh]);

  const start = async () => {
    cancelled.current = false;
    setSaveNote(null);
    const p = editor.get().project;
    const base = safeName(name);
    const steps = [s.video, s.audio, s.gif].filter(Boolean).length + 1;
    let step = 0;
    const files: OutFile[] = [];
    const add = (kind: OutFile['kind'], filename: string, blob: Blob) => files.push({ kind, filename, blob, url: URL.createObjectURL(blob) });
    const stageOf = (label: string, counts = true) => {
      if (counts) step++;
      const at = Math.max(1, step);
      setPhase({ kind: 'working', stage: label, progress: 0, step: at, steps });
      return (f: number) => setPhase({ kind: 'working', stage: label, progress: f, step: at, steps });
    };
    const t0 = performance.now();
    let video: EncodeResult | null = null;
    try {
      let sound: AudioBuffer | null = null;
      if (s.video || s.audio) {
        stageOf('Mixing sound', false);
        sound = await mixProjectAudio(p);
      }
      if (cancelled.current) throw new Cancelled();
      if (s.video) {
        const progress = stageOf('Rendering video');
        video = await exportProject(p, {
          width: w,
          height: h,
          fps,
          bitrate,
          codec,
          container,
          audio: sound,
          onProgress: progress,
          isCancelled: () => cancelled.current,
          firstFrame: p.cover?.first ? await coverBitmap(p, w, h) : null,
        });
        add('video', `${base}.${video.container}`, video.blob);
      }
      if (s.audio) {
        stageOf('Saving sound');
        if (!sound) throw new Error('The timeline has no sound to export. Turn Sound off, or add a clip with sound.');
        const fmt = AUDIO_FORMATS.find((f) => f.id === audioFormat)!;
        const blob = audioFormat === 'wav' ? wavFile(sound) : await encodeAudioFile(sound, audioFormat, AUDIO_BPS);
        add('audio', `${base}.${fmt.ext}`, blob);
      }
      if (cancelled.current) throw new Cancelled();
      if (s.gif) {
        const progress = stageOf('Making GIF');
        add('gif', `${base}.gif`, await exportGif(p, { width: gw, height: gh, fps: GIF_FPS, onProgress: progress, isCancelled: () => cancelled.current }));
      }
      if (cancelled.current) throw new Cancelled();
      stageOf('Saving cover');
      if (wantCaptions) {
        add('captions', captionFileName(p, base, capPick, s.captionFormat), captionBlob(p, capPick, s.captionFormat));
      }
      if (s.video || s.gif) {
        const [cw, ch] = s.video ? [w, h] : [gw, gh];
        add('cover', `${base} cover.jpg`, await renderCover(p, cw, ch));
      }
      setPhase({ kind: 'done', files, video, seconds: (performance.now() - t0) / 1000 });
    } catch (e) {
      files.forEach((f) => URL.revokeObjectURL(f.url));
      if (e instanceof Cancelled || cancelled.current) setPhase({ kind: 'settings' });
      else setPhase({ kind: 'error', message: (e as Error).message || String(e) });
    }
  };

  const saveOne = async (f: OutFile): Promise<boolean> => {
    const r = await saveFile(f.filename, f.blob);
    setSaveNote(
      r === 'saved' || r === 'downloaded'
        ? `Saved ${f.filename}${savedWhere()}.`
        : r === 'declined'
          ? 'Saving was cancelled.'
          : r === 'busy'
            ? 'Another save is still open. Finish it, then try again.'
            : 'This page could not save the file. Right-click the preview and choose "Save as".',
    );
    return r === 'saved' || r === 'downloaded';
  };
  const saveAll = async (files: OutFile[]) => {
    let n = 0;
    for (const f of files) {
      if (!(await saveOne(f))) return;
      n++;
    }
    if (n > 1) setSaveNote(`Saved ${n} files${savedWhere()}.`);
  };

  // Step 132: the share sheet, for sending the files to other apps.
  const shareSome = async (list: OutFile[]) => {
    const files = list.map((f) => shareableFile(f.filename, f.blob)).filter((f): f is File => !!f);
    if (!files.length) return;
    const r = await shareFiles(files, editor.get().project.name);
    setSaveNote(shareNote(r, files.length === 1 ? files[0]!.name : `${files.length} files`));
  };

  const close = () => {
    cancelled.current = true;
    onClose();
  };
  // Escape closes the dialog like the close button, except while a video is being made
  const onEscape = useRef(() => {});
  onEscape.current = () => {
    if (phase.kind !== 'working') close();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // the cover editor opened from here closes first
      if (coverUi.get().open) return;
      e.preventDefault();
      e.stopPropagation();
      onEscape.current();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, []);

  const codecOptions = VIDEO_CODECS.map((c) => ({
    id: c.id,
    label: c.label,
    disabled: !codecOk(c.id),
    title: codecOk(c.id) ? c.note : `This browser can't make ${c.label} at ${w}×${h}`,
  }));

  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && phase.kind !== 'working' && close()}>
      <div className={'modal export-modal' + (phase.kind === 'settings' ? ' wide' : '')} role="dialog" aria-labelledby="ex-title" aria-modal="true">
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
              <div className="export-grid">
                <Cover />
                <div className="export-settings">
                  <label className="field">
                    <span>Name</span>
                    <input className="input" value={name} onChange={(e) => setName(e.target.value)} />
                  </label>
                  <Part title="Video" on={s.video} set={(v) => put({ video: v })}>
                    <Seg
                      label="Resolution"
                      value={s.res}
                      options={EXPORT_RESOLUTIONS.map((r) => ({
                        id: r.short as number,
                        label: r.label,
                        disabled: !resOk(r.short),
                        title: resOk(r.short) ? undefined : "This browser can't make video this size",
                      }))}
                      set={(v) => put({ res: v })}
                    />
                    <Seg label="Bit rate" value={s.level} options={BITRATE_LEVELS} set={(v) => put({ level: v })} />
                    {s.level === 'custom' && (
                      <label className="field">
                        <span>Mbps</span>
                        <input
                          className="input"
                          type="number"
                          aria-label="Custom bit rate in Mbps"
                          min={0.5}
                          max={100}
                          step={0.5}
                          value={s.customMbps}
                          onChange={(e) => put({ customMbps: Number(e.target.value) })}
                        />
                      </label>
                    )}
                    <Seg label="Codec" value={codec} options={codecOptions} set={(v) => put({ codec: v })} />
                    <Seg
                      label="Format"
                      value={container}
                      options={(['mp4', 'mov', 'webm'] as const).map((c) => ({
                        id: c,
                        label: c.toUpperCase(),
                        disabled: !containers.includes(c),
                        title: c === 'mov' ? 'QuickTime file, for Apple apps and editors (H.264 or HEVC)' : undefined,
                      }))}
                      set={(v) => put({ container: v })}
                    />
                    <Seg label="Frame rate" value={fps} options={EXPORT_FRAME_RATES.map((f) => ({ id: f as number, label: String(f) }))} set={setFps} />
                    <p className="kf-hint export-line" data-testid="export-video-line">
                      {container.toUpperCase()} · {w}×{h} · {fps} fps · {VIDEO_CODECS.find((c) => c.id === codec)!.label} · {mbps(bitrate)}
                      {codec !== s.codec ? ` (${VIDEO_CODECS.find((c) => c.id === s.codec)!.label} isn't available here)` : ''}
                    </p>
                  </Part>
                  <Part title="Sound" on={s.audio} set={(v) => put({ audio: v })}>
                    <Seg
                      label="Format"
                      value={audioFormat}
                      options={AUDIO_FORMATS.map((f) => ({
                        id: f.id,
                        label: f.label,
                        disabled: !audioSupport[f.id],
                        title: audioSupport[f.id] ? f.note : `This browser can't write ${f.label}`,
                      }))}
                      set={(v) => put({ audioFormat: v })}
                    />
                    <p className="kf-hint export-line">A separate sound file of the whole timeline{s.video ? '. The video keeps its sound too.' : '.'}</p>
                  </Part>
                  <Part title="GIF" on={s.gif} set={(v) => put({ gif: v })}>
                    <Seg label="Resolution" value={s.gifRes} options={GIF_RESOLUTIONS.map((r) => ({ id: r.short as number, label: r.label }))} set={(v) => put({ gifRes: v })} />
                    <p className="kf-hint export-line">
                      {gw}×{gh} · {GIF_FPS} fps · loops, no sound
                    </p>
                  </Part>
                  <Part title="Captions" on={wantCaptions} disabled={!captionsAvailable} set={(v) => put({ captions: v })}>
                    {sets.length > 0 && (
                      <Seg
                        label="Lines"
                        value={capSet}
                        options={[...sets.map((x) => ({ id: x.group, label: x.label })), { id: 'all', label: 'All text' }]}
                        set={(v) => setCapSet(v)}
                      />
                    )}
                    {capSet !== 'all' && capPartner && (
                      <div className="field switch-field">
                        <span>Both languages</span>
                        <button
                          type="button"
                          role="switch"
                          aria-checked={capBoth}
                          aria-label="Both languages in one file"
                          className={'switch' + (capBoth ? ' on' : '')}
                          onClick={() => setCapBoth(!capBoth)}
                        >
                          <span />
                        </button>
                      </div>
                    )}
                    <Seg label="Format" value={s.captionFormat} options={CAPTION_FORMATS} set={(v) => put({ captionFormat: v })} />
                    <p className="kf-hint export-line" data-testid="export-captions-line">
                      {capCount} {capCount === 1 ? 'line' : 'lines'}
                      {capSet === 'all' ? ' from every text that shows, with start and end times.' : capBoth && capPartner ? ', each with its translation under it.' : ', with start and end times.'}
                    </p>
                  </Part>
                  {!captionsAvailable && <p className="kf-hint export-line">Add text to the timeline to export captions.</p>}
                </div>
              </div>
              <div className="modal-actions export-foot">
                <span className="muted export-estimate" data-testid="export-estimate">
                  {nothing ? 'Turn on at least one kind of file.' : `About ${sizeText(estimate)} · ${shortDuration(duration)}. Made on this device; nothing is uploaded.`}
                </span>
                <button className="btn" onClick={close}>
                  Cancel
                </button>
                <button className="btn primary" disabled={!supported || duration <= 0 || nothing} onClick={() => void start()}>
                  <IconExport size={16} /> Export
                </button>
              </div>
            </>
          )}
          {phase.kind === 'working' && (
            <>
              <p style={{ margin: '8px 0 0' }}>
                {phase.stage}… {Math.round(phase.progress * 100)}%{phase.steps > 1 ? ` · part ${Math.min(phase.step, phase.steps)} of ${phase.steps}` : ''}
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
          {phase.kind === 'done' && <Done phase={phase} note={saveNote} onSave={saveOne} onSaveAll={saveAll} onShare={shareSome} onBack={() => setPhase({ kind: 'settings' })} />}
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

function Done({
  phase,
  note,
  onSave,
  onSaveAll,
  onShare,
  onBack,
}: {
  phase: Extract<Phase, { kind: 'done' }>;
  note: string | null;
  onSave: (f: OutFile) => Promise<boolean>;
  onSaveAll: (files: OutFile[]) => Promise<void>;
  onShare: (files: OutFile[]) => Promise<void>;
  onBack: () => void;
}) {
  const { files, video } = phase;
  // which files the share sheet here can take, worked out once
  const [canShare] = useState(() => {
    const ok = new Set<string>();
    for (const f of files) {
      const file = shareableFile(f.filename, f.blob);
      if (file && canShareFiles([file])) ok.add(f.filename);
    }
    return ok;
  });
  const onPhone = currentLayout() !== 'computer';
  const vf = files.find((f) => f.kind === 'video');
  const gif = files.find((f) => f.kind === 'gif');
  const sound = files.find((f) => f.kind === 'audio');
  const main = vf ?? gif ?? sound ?? files[0];
  return (
    <>
      {vf ? (
        <video className="export-preview" src={vf.url} controls playsInline />
      ) : gif ? (
        <img className="export-preview" src={gif.url} alt="GIF preview" />
      ) : sound ? (
        <audio className="export-preview-audio" src={sound.url} controls />
      ) : null}
      <p className="muted" style={{ fontSize: 12, margin: 0 }}>
        {vf && video
          ? `${vf.filename} · ${sizeText(vf.blob.size)} · made in ${phase.seconds.toFixed(0)} s · ${video.video}${video.audio ? ` + ${video.audio}` : ''}`
          : `${files.length} ${files.length === 1 ? 'file' : 'files'} · made in ${phase.seconds.toFixed(0)} s`}
      </p>
      {video?.silent && <div className="note">This browser couldn't encode sound, so the video has no audio. Chrome or Edge on a computer can.</div>}
      {video && video.container === 'mov' && video.audio === 'PCM' && (
        <div className="note" data-testid="pcm-note">
          This browser can't make AAC sound, so the MOV's sound is stored uncompressed. It plays everywhere and the
          file is a little larger.
        </div>
      )}
      {video && video.container === 'mp4' && video.audio === 'Opus' && (
        <div className="note" data-testid="opus-note">
          This browser can't make AAC sound, so the MP4's sound is Opus. It plays in browsers, YouTube and most apps, but
          some players (QuickTime and older phones) may play it without sound. Chrome or Edge on Windows or a Mac make AAC.
        </div>
      )}
      <ul className="export-files" aria-label="Exported files">
        {files.map((f) => (
          <li key={f.filename}>
            <span className="export-file-kind">{KIND_LABEL[f.kind]}</span>
            <span className="export-file-name" title={f.filename}>
              {f.filename}
            </span>
            <span className="export-file-size">{sizeText(f.blob.size)}</span>
            {canShare.has(f.filename) && (
              <button className="btn" aria-label={`Share ${f.filename}`} onClick={() => void onShare([f])}>
                Share
              </button>
            )}
            <button className="btn" aria-label={`Save ${f.filename}`} onClick={() => void onSave(f)}>
              Save
            </button>
          </li>
        ))}
      </ul>
      {note && <div className="note">{note}</div>}
      <div className="modal-actions">
        <button className="btn" onClick={onBack}>
          Change settings
        </button>
        {main && canShare.has(main.filename) && (
          <button
            className={'btn' + (onPhone ? ' primary' : '')}
            data-testid="share-main"
            onClick={() => void onShare([main])}
            title="Send it to another app: messages, mail, social apps, or your photos"
          >
            <IconShare size={15} /> Share {vf ? 'video' : KIND_LABEL[main.kind].toLowerCase()}
          </button>
        )}
        {main && (
          <button className={'btn' + (onPhone && canShare.has(main.filename) ? '' : ' primary')} onClick={() => void (vf ? onSave(vf) : onSaveAll(files))}>
            {vf ? 'Save video' : files.length > 1 ? 'Save all' : `Save ${KIND_LABEL[main.kind].toLowerCase()}`}
          </button>
        )}
      </div>
    </>
  );
}
