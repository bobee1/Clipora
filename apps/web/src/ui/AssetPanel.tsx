import { addScrollingText } from '../state/scrollActions';
import { VisualizerGallery } from './VisualizerPanel';
import { openViewer, partFor, useMarks } from '../state/marks';
import { TabStrip } from './TabStrip';
import { AutoEditPanel } from './AutoEditPanel';
import { CollagePanel } from './CollagePanel';
import { RecordPanel } from './RecordPanel';
import { useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { hasMarks, needsProxy, rgba, sceneClips, shortDuration } from '@clipora/core';
import { editor, useEditor, type AssetTab } from '../state/editor';
import { addColor, addMediaToTimeline, addText, importFiles, loadSampleProject, removeMedia } from '../state/actions';
import { allMedia, getMedia, type RuntimeMedia } from '../media/library';
import { useProxies } from '../media/proxy';
import { extractFromFiles, extractFromMedia, extractedFrom, videosWithSound } from '../state/extractActions';
import { MusicLibrary } from './MusicPanel';
import { StockLibrary } from './StockPanel';
import { ShortsPanel } from './ShortsPanel';
import { BrandTab } from './BrandPanel';
import {
  IconAdjust,
  IconBrand,
  IconAudio,
  IconEffects,
  IconFilter,
  IconLayout,
  IconMedia,
  IconPlus,
  IconSticker,
  IconText,
  IconTransition,
  IconUpload,
  IconTrash,
  IconEye,
} from './icons';
import { SourceViewer } from './SourceViewer';
import { TEXT_PRESETS } from './textPresets';
import { endDrag, mediaPayload, startDrag } from './dnd';
import { TransitionsTab } from './TransitionsPanel';
import { AdjustTab, FiltersTab } from './GradePanel';
import { EffectsTab } from './EffectsPanel';
import { StickersTab } from './StickersPanel';
import { LayoutTab } from './LayoutPanel';
import { CaptionsAsset } from './CaptionsPanel';
import { TranscriptAsset } from './TranscriptPanel';
import { TextTemplates } from './TextTemplatesPanel';
import { SoundEffects } from './SfxPanel';

export const TABS: { id: AssetTab; label: string; icon: (p: { size?: number }) => JSX.Element; step?: number }[] = [
  { id: 'media', label: 'Media', icon: IconMedia },
  { id: 'audio', label: 'Audio', icon: IconAudio },
  { id: 'text', label: 'Text', icon: IconText },
  { id: 'stickers', label: 'Stickers', icon: IconSticker },
  { id: 'effects', label: 'Effects', icon: IconEffects },
  { id: 'transitions', label: 'Transitions', icon: IconTransition },
  { id: 'filters', label: 'Filters', icon: IconFilter },
  { id: 'adjust', label: 'Adjust', icon: IconAdjust },
  { id: 'layout', label: 'Layout', icon: IconLayout },
  { id: 'brand', label: 'Brand', icon: IconBrand },
];

const COLORS = ['#000000', '#ffffff', '#ff4f73', '#ff9f43', '#ffd84a', '#3ccf91', '#2fb8ff', '#6c5ce7', '#1e2a44', '#3b2b2b', '#c8b9a6', '#7a7f87'];

export function pickFiles(accept: string, onFiles: (f: File[]) => void) {
  const inp = document.createElement('input');
  inp.type = 'file';
  inp.multiple = true;
  inp.accept = accept;
  inp.onchange = () => onFiles([...(inp.files ?? [])]);
  inp.click();
}

function ImportBox({ accept, label, hint }: { accept: string; label: string; hint: string }) {
  const [over, setOver] = useState(false);
  return (
    <div
      className={'import-box' + (over ? ' drag' : '')}
      onDragOver={(e) => {
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          e.stopPropagation();
          setOver(true);
        }
      }}
      onDragLeave={() => setOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        e.stopPropagation();
        setOver(false);
        void importFiles([...e.dataTransfer.files]);
      }}
    >
      <button className="btn primary" onClick={() => pickFiles(accept, (f) => void importFiles(f))}>
        <IconUpload size={16} /> {label}
      </button>
      <span>{hint}</span>
    </div>
  );
}

/** On a heavy video's card while proxies are on: Proxy once its small copy is ready, or how far along it is. */
function ProxyBadge({ m }: { m: RuntimeMedia }) {
  const on = useProxies((s) => s.on);
  const making = useProxies((s) => s.making === m.asset.id);
  const progress = useProxies((s) => s.progress);
  if (!on || !needsProxy(m.asset)) return null;
  if (m.proxy) return <span className="proxy-badge" data-testid="proxy-badge" title="Plays from a proxy while you edit">Proxy</span>;
  if (making) return <span className="proxy-badge busy" data-testid="proxy-badge">Proxy {Math.round(progress * 100)}%</span>;
  return null;
}

/** The kind of animated picture, for its badge. */
function animLabel(mime: string, name: string): string {
  const t = (mime || '').toLowerCase();
  const ext = (name.split('.').pop() || '').toLowerCase();
  if (t.includes('gif') || ext === 'gif') return 'GIF';
  if (t.includes('webp') || ext === 'webp') return 'WebP';
  return 'APNG';
}

function MediaCard({ m, used }: { m: RuntimeMedia; used: boolean }) {
  const a = m.asset;
  const marks = useMarks(a.id);
  const part = a.kind === 'video' && hasMarks(marks) ? partFor(a) : null;
  return (
    <div
      className="media-card"
      draggable
      onDragStart={(e) => startDrag(e, mediaPayload(a, partFor(a)))}
      onDragEnd={endDrag}
      onDoubleClick={() => addMediaToTimeline(a.id)}
      title={`${a.name}\nDrag to the timeline, or press + to add at the playhead. Hold Alt and drop it on a clip to replace that clip`}
    >
      <div className="thumb" style={{ backgroundImage: m.poster ? `url(${m.poster})` : undefined }}>
        {!m.poster && (a.kind === 'audio' ? <IconAudio size={22} /> : <span className="spinner" />)}
      </div>
      {a.kind === 'video' && <span className="dur">{shortDuration(a.duration)}</span>}
      {a.kind === 'image' && a.anim && (
        <span className="dur anim-badge" data-testid="anim-badge" title={`Animated picture: ${a.anim.frames} frames, ${a.anim.duration.toFixed(2)} s a loop`}>
          {animLabel(a.mime, a.name)} {shortDuration(a.anim.duration)}
        </span>
      )}
      {used && <span className="used">Added</span>}
      {part && (
        <span className="marked-badge" data-testid="marked-badge" title={`Marked part: ${part.inPoint.toFixed(2)} s to ${(part.inPoint + part.duration).toFixed(2)} s`}>
          {shortDuration(part.duration)} marked
        </span>
      )}
      <ProxyBadge m={m} />
      {a.kind === 'video' && (
        <button className="preview" aria-label={`Preview ${a.name}`} title="Preview and mark the part to add" onClick={() => openViewer(a.id)}>
          <IconEye size={13} />
        </button>
      )}
      <button className="add" aria-label={`Add ${a.name} to the timeline`} onClick={() => addMediaToTimeline(a.id)}>
        <IconPlus size={14} />
      </button>
      <div className="name">{a.name}</div>
    </div>
  );
}

/** A sound row's marked length, when part of it is marked. */
function AudioMarks({ id }: { id: string }) {
  const marks = useMarks(id);
  const m = getMedia(id);
  if (!m || !hasMarks(marks)) return null;
  return (
    <span className="marked-badge inline" data-testid="marked-badge">
      {shortDuration(partFor(m.asset).duration)} marked
    </span>
  );
}

function MediaTab() {
  useEditor((s) => s.mediaVersion);
  const project = useEditor((s) => s.project);
  const used = useMemo(() => new Set(sceneClips(project).map((x) => x.clip.mediaId)), [project]);
  const [nav, setNav] = useState<'import' | 'library' | 'colors' | 'record' | 'auto' | 'collage' | 'shorts'>('import');
  const items = allMedia().filter((m) => m.asset.kind !== 'audio' && !m.asset.derived);
  return (
    <div className="asset-body">
      <nav className="asset-nav">
        <button className={nav === 'import' ? 'on' : ''} onClick={() => setNav('import')}>
          Your files
        </button>
        <button className={nav === 'library' ? 'on' : ''} onClick={() => setNav('library')}>
          Library
        </button>
        <button className={nav === 'colors' ? 'on' : ''} onClick={() => setNav('colors')}>
          Solid color
        </button>
        <button className={nav === 'record' ? 'on' : ''} onClick={() => setNav('record')}>
          Record
        </button>
        <button className={nav === 'auto' ? 'on' : ''} onClick={() => setNav('auto')}>
          Auto edit
        </button>
        <button className={nav === 'collage' ? 'on' : ''} onClick={() => setNav('collage')}>
          Collage
        </button>
        <button className={nav === 'shorts' ? 'on' : ''} onClick={() => setNav('shorts')}>
          Shorts
        </button>
      </nav>
      <div className="asset-content">
        {nav === 'collage' ? (
          <CollagePanel />
        ) : nav === 'shorts' ? (
          <ShortsPanel />
        ) : nav === 'auto' ? (
          <AutoEditPanel />
        ) : nav === 'library' ? (
          <StockLibrary />
        ) : nav === 'record' ? (
          <RecordPanel />
        ) : nav === 'import' ? (
          <>
            <ImportBox accept="video/*,image/*" label="Import" hint="Video and photos. You can also drop files here." />
            {items.length === 0 ? (
              <div style={{ textAlign: 'center' }} className="muted">
                <p>Nothing imported yet.</p>
                <button className="btn" onClick={() => void loadSampleProject()}>
                  Add sample clips
                </button>
              </div>
            ) : (
              <div className="media-grid">
                {items.map((m) => (
                  <MediaCard key={m.asset.id} m={m} used={used.has(m.asset.id)} />
                ))}
              </div>
            )}
          </>
        ) : (
          <>
            <div className="subhead">Solid color clips</div>
            <div className="color-grid">
              {COLORS.map((c) => (
                <div
                  key={c}
                  className="color-chip"
                  style={{ background: c }}
                  draggable
                  role="button"
                  tabIndex={0}
                  aria-label={`Add a ${c} color clip`}
                  onDragStart={(e) => startDrag(e, { type: 'color', color: c })}
                  onDragEnd={endDrag}
                  onClick={() => addColor(c)}
                  onKeyDown={(e) => e.key === 'Enter' && addColor(c)}
                />
              ))}
            </div>
            <p className="muted" style={{ fontSize: 12 }}>
              Click to add at the playhead, or drag onto the timeline.
            </p>
          </>
        )}
      </div>
    </div>
  );
}

type AudioNav = 'yours' | 'music' | 'sfx' | 'visualizer';
const AUDIO_NAV: { id: AudioNav; label: string }[] = [
  { id: 'yours', label: 'Your audio' },
  { id: 'music', label: 'Music' },
  { id: 'sfx', label: 'Sound effects' },
  { id: 'visualizer', label: 'Visualizer' },
];
/** The Audio panel's section, kept while other panels are open. */
let audioNav: AudioNav = 'yours';

/** Extract audio: keep only the sound of a video, from a file on the device or a video already in the project. */
function ExtractAudio() {
  useEditor((s) => s.mediaVersion);
  const vids = videosWithSound();
  return (
    <div className="extract-box" data-testid="extract-audio">
      <div className="subhead">Extract audio</div>
      <div className="extract-pick">
        <button className="btn" onClick={() => pickFiles('video/*', (f) => void extractFromFiles(f))}>
          <IconUpload size={16} /> From a video file
        </button>
        <span className="muted">Only the sound is added, the video isn't.</span>
      </div>
      {vids.length > 0 && (
        <>
          <div className="extract-label muted">From this project's videos</div>
          {vids.map((v) => {
            const done = extractedFrom(v.id);
            return (
              <div key={v.id} className="extract-row">
                <span className="meta">
                  <b>{v.name}</b>
                  <span>{shortDuration(v.duration)}</span>
                </span>
                <button
                  className="btn small"
                  aria-label={done ? `The sound of ${v.name} is in Your audio` : `Extract the sound of ${v.name}`}
                  disabled={!!done}
                  onClick={() => void extractFromMedia(v.id)}
                >
                  {done ? 'Extracted' : 'Extract'}
                </button>
              </div>
            );
          })}
        </>
      )}
    </div>
  );
}

function AudioTab() {
  useEditor((s) => s.mediaVersion);
  const project = useEditor((s) => s.project);
  const used = useMemo(() => new Set(sceneClips(project).map((x) => x.clip.mediaId)), [project]);
  const items = allMedia().filter((m) => m.asset.kind === 'audio' && !m.asset.derived);
  const [nav, setNavState] = useState<AudioNav>(audioNav);
  const setNav = (n: AudioNav) => {
    audioNav = n;
    setNavState(n);
  };
  return (
    <div className="asset-body">
      <nav className="asset-nav" aria-label="Audio sections">
        {AUDIO_NAV.map((n) => (
          <button key={n.id} className={nav === n.id ? 'on' : ''} aria-pressed={nav === n.id} onClick={() => setNav(n.id)}>
            {n.label}
          </button>
        ))}
      </nav>
      <div className="asset-content">
        {nav === 'visualizer' ? (
          <VisualizerGallery />
        ) : nav === 'sfx' ? (
          <SoundEffects />
        ) : nav === 'yours' ? (
          <>
            <ImportBox accept="audio/*" label="Import audio" hint="Music, voice-over or sound effects." />
            <ExtractAudio />
            {items.length === 0 && <p className="muted">No audio yet. Video clips keep their own sound.</p>}
            {items.map((m) => (
              <div
                key={m.asset.id}
                className="audio-row"
                draggable
                onDragStart={(e) => startDrag(e, mediaPayload(m.asset, partFor(m.asset)))}
                onDragEnd={endDrag}
                onDoubleClick={() => addMediaToTimeline(m.asset.id)}
              >
                <span className="wave">
                  <IconAudio size={20} />
                </span>
                <span className="meta">
                  <b>{m.asset.name}</b>
                  <span>
                    {shortDuration(m.asset.duration)}
                    {m.asset.fromVideo ? ' · from a video' : ''}
                    {used.has(m.asset.id) ? ' · added' : ''}
                  </span>
                </span>
                <AudioMarks id={m.asset.id} />
                <button className="icon-btn" aria-label={`Preview ${m.asset.name}`} title="Preview and mark the part to add" onClick={() => openViewer(m.asset.id)}>
                  <IconEye size={16} />
                </button>
                <button className="icon-btn" aria-label={`Add ${m.asset.name}`} onClick={() => addMediaToTimeline(m.asset.id)}>
                  <IconPlus />
                </button>
                <button className="icon-btn" aria-label={`Remove ${m.asset.name} from the project`} onClick={() => void removeMedia(m.asset.id)}>
                  <IconTrash size={16} />
                </button>
              </div>
            ))}
          </>
        ) : (
          <MusicLibrary />
        )}
      </div>
    </div>
  );
}

type TextNav = 'text' | 'templates' | 'captions' | 'transcript';
const TEXT_NAV: { id: TextNav; label: string }[] = [
  { id: 'text', label: 'Add text' },
  { id: 'templates', label: 'Templates' },
  { id: 'captions', label: 'Captions' },
  { id: 'transcript', label: 'Transcript' },
];
/** The Text panel's section, kept while other panels are open. */
let textNav: TextNav = 'text';

function TextTab() {
  const [nav, setNavState] = useState<TextNav>(textNav);
  const setNav = (n: TextNav) => {
    textNav = n;
    setNavState(n);
  };
  return (
    <div className="asset-body">
      <nav className="asset-nav" aria-label="Text sections">
        {TEXT_NAV.map((n) => (
          <button key={n.id} className={nav === n.id ? 'on' : ''} aria-pressed={nav === n.id} onClick={() => setNav(n.id)}>
            {n.label}
          </button>
        ))}
      </nav>
      <div className="asset-content">
        {nav === 'text' && (
          <>
      <button className="btn primary" style={{ width: '100%', marginBottom: 14 }} onClick={() => addText()}>
        <IconPlus size={16} /> Add text
      </button>
      <div className="btn-row" style={{ marginBottom: 14 }} data-testid="scroll-presets">
        <button className="btn" onClick={() => addScrollingText('credits')} title="Credits that roll up the frame, ready to change">
          Rolling credits
        </button>
        <button className="btn" onClick={() => addScrollingText('ticker')} title="A line that runs across the frame on a strip">
          News ticker
        </button>
      </div>
      <div className="subhead">Text styles</div>
      <div className="text-presets">
        {TEXT_PRESETS.map((p) => {
          const s = p.style;
          return (
            <div
              key={p.name}
              className="text-preset"
              draggable
              role="button"
              tabIndex={0}
              title={`${p.name}: click to add at the playhead, or drag onto the timeline`}
              onDragStart={(e) => startDrag(e, { type: 'text', style: s })}
              onDragEnd={endDrag}
              onClick={() => addText(s)}
              onKeyDown={(e) => e.key === 'Enter' && addText(s)}
            >
              <FitSpan
                style={{
                  fontFamily: `"${s.font}", Inter`,
                  fontWeight: s.bold ? 700 : 400,
                  fontStyle: s.italic ? 'italic' : 'normal',
                  fontSize: Math.min(26, (s.size ?? 96) / 4.2),
                  color: s.color ?? '#fff',
                  letterSpacing: (s.letterSpacing ?? 0) / 5,
                  WebkitTextStroke: s.strokeWidth ? `${Math.min(1.5, s.strokeWidth / 4)}px ${s.strokeColor}` : undefined,
                  background: s.background ? rgba(s.background, s.bgOpacity ?? 1) : undefined,
                  padding: s.background ? '2px 6px' : 0,
                  borderRadius: s.background ? Math.min(12, (s.bgRadius ?? 0.25) * 16) : 4,
                  whiteSpace: 'nowrap',
                  textShadow: s.glow ? `0 0 6px ${s.glowColor}, 0 0 10px ${s.glowColor}` : s.shadow === false ? 'none' : '0 1px 4px rgba(0,0,0,.6)',
                }}
                curve={s.curve}
              >
                {s.content}
              </FitSpan>
            </div>
          );
        })}
      </div>
          </>
        )}
        {nav === 'templates' && <TextTemplates />}
        {nav === 'captions' && <CaptionsAsset />}
        {nav === 'transcript' && <TranscriptAsset onCaptions={() => setNav('captions')} />}
      </div>
    </div>
  );
}

function Soon({ tab }: { tab: (typeof TABS)[number] }) {
  const Icon = tab.icon;
  return (
    <div className="soon">
      <span className="side-icon">
        <Icon size={20} />
      </span>
      <b>{tab.label}</b>
      <span>This panel arrives in feature step {tab.step} of the roadmap, built one feature at a time.</span>
    </div>
  );
}

export function AssetPanel() {
  const tab = useEditor((s) => s.assetTab);
  const def = TABS.find((t) => t.id === tab)!;
  return (
    <section className="panel asset-panel" aria-label="Assets">
      <SourceViewer />
      <TabStrip className="asset-tabs" label="Asset tabs" active={tab}>
        {TABS.map((t) => {
          const Icon = t.icon;
          return (
            <button
              key={t.id}
              role="tab"
              aria-selected={tab === t.id}
              tabIndex={tab === t.id ? 0 : -1}
              className={'asset-tab' + (tab === t.id ? ' on' : '')}
              onClick={() => editor.set({ assetTab: t.id })}
            >
              <Icon size={19} />
              {t.label}
            </button>
          );
        })}
      </TabStrip>
      <div style={{ flex: 1, minHeight: 0, display: 'flex', flexDirection: 'column' }}>
        {tab === 'media' && <MediaTab />}
        {tab === 'audio' && <AudioTab />}
        {tab === 'text' && <TextTab />}
        {tab === 'stickers' && <StickersTab />}
        {tab === 'effects' && <EffectsTab />}
        {tab === 'transitions' && <TransitionsTab />}
        {tab === 'filters' && <FiltersTab />}
        {tab === 'adjust' && <AdjustTab />}
        {tab === 'layout' && <LayoutTab />}
        {tab === 'brand' && <BrandTab />}
        {def.step && <Soon tab={def} />}
      </div>
    </section>
  );
}

/** A text sample that shrinks to fit its tile, so a long or wide style is never cut off. */
function FitSpan({ style, curve, children }: { style: CSSProperties; curve?: number; children: ReactNode }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [fit, setFit] = useState(1);
  useLayoutEffect(() => {
    const el = ref.current;
    const box = el?.parentElement;
    if (!el || !box) return;
    const measure = () => {
      // a tilted (arched) sample looks wider than it measures, so it gets less room
      const room = (box.clientWidth - 16) * (curve ? 0.86 : 1);
      const w = el.offsetWidth;
      setFit(w > room && w > 0 ? room / w : 1);
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(box);
    ro.observe(el); // the words grow when their font arrives
    void document.fonts?.ready.then(measure);
    return () => ro.disconnect();
  }, [children, curve]);
  const turn = curve ? ` perspective(60px) rotateX(${curve > 0 ? 8 : -8}deg)` : '';
  return (
    <span ref={ref} style={{ ...style, display: 'inline-block', transform: fit < 1 || turn ? `scale(${fit})${turn}` : undefined }}>
      {children}
    </span>
  );
}
