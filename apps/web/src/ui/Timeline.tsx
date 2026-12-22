import { startReplace } from '../state/replaceActions';
import { addVisualizer } from '../state/visualizerActions';
import { bladeAt, bladeCut, getTool, setTool, useTool } from '../state/tool';
import { clipLength, prefs } from '../state/prefs';
import { openClipMenu } from './ClipMenu';
import { useCoverPicture } from './CoverDialog';
import { openCover } from '../state/coverActions';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  addClip,
  canReplaceWith,
  replaceable,
  type MediaKind,
  addTrack,
  clipById,
  clipEnd,
  createClip,
  clipsInRange,
  freeKindFor,
  magnetOn,
  linkOn,
  moveClip,
  moveClips,
  projectDuration,
  snap,
  snapPoints,
  transitionName,
  transitionSpans,
  trimClip,
  type Clip,
  type Project,
  toFrame, wholeFrames } from '@clipora/core';
import {
  beginGesture,
  cancelGesture,
  edit,
  editor,
  endGesture,
  getPlayhead,
  gestureUpdate,
  onPlayhead,
  redo,
  select,
  undo,
  useEditor,
} from '../state/editor';
import { deleteSelection, duplicateSelection, importFiles, splitAtPlayhead } from '../state/actions';
import { addSticker } from '../state/stickerActions';
import { addTextTemplate } from '../state/textTemplateActions';
import { addMusic } from '../state/musicActions';
import { addStock } from '../state/stockActions';
import { addSfx } from '../state/sfxActions';
import {
  addMarkerAtPlayhead,
  deleteToPlayhead,
  freezeFrame,
  selectMarker,
  toggleMainMagnet,
  toggleLinkClips,
  stopReverse,
  toggleReverse,
  useReverseJob,
} from '../state/timelineActions';
import { Markers } from './Markers';
import { getSkim, onSkim, setSkim, togglePreviewAxis, useSkimOn } from '../state/skim';
import { flipSelection, openCrop, rotateSelection } from '../state/frameActions';
import { BeatSyncButton } from './BeatSync';
import { canSeparate, separateAudio, soundClipAt, startVoiceover, toggleBeatAtPlayhead, useRec } from '../state/audioActions';
import { getMedia, mediaDuration } from '../media/library';
import { player } from '../engine/player';
import { ClipView } from './ClipView';
import { timelineCommands, useKeymapVersion, withKeys } from './shortcuts';
import { currentDrag, endDrag, type DragPayload } from './dnd';
import { applyTransition, cutsOf, nearestCut, selectTransition } from '../state/transitionActions';
import { applyFilter } from '../state/gradeActions';
import { addEffect, addFilterLayer } from '../state/layerActions';
import { layoutRows, RULER_H, rulerLabel, targetAt, tickSpacing, type DropTarget, type Row } from './timelineLayout';
import {
  IconCopy,
  IconBeat,
  IconMic,
  IconSeparate,
  IconEye,
  IconEyeOff,
  IconFit,
  IconLayers,
  IconLock,
  IconMagnet,
  IconLink,
  IconSkim,
  IconPointer,
  IconBlade,
  IconMute,
  IconRedo,
  IconSplit,
  IconTrash,
  IconUndo,
  IconUnlock,
  IconVideoTrack,
  IconVolume,
  IconZoomIn,
  IconZoomOut,
  IconAudio,
  IconEffects,
  IconDeleteLeft,
  IconDeleteRight,
  IconFreeze,
  IconCrop,
  IconMirror,
  IconRotate,
  IconReverse,
  IconMarker,
  IconMainMagnet,
  IconCompound,
  IconUncompound,
} from './icons';
import { CompoundBar } from './CompoundPanel';
import { breakApartCompound, createCompound } from '../state/compoundActions';

const MIN_ZOOM = 4;
const MAX_ZOOM = 600;
const zoomToSlider = (z: number) => Math.log(z / MIN_ZOOM) / Math.log(MAX_ZOOM / MIN_ZOOM);
const sliderToZoom = (v: number) => MIN_ZOOM * (MAX_ZOOM / MIN_ZOOM) ** v;

function Ruler({ zoom, fps, scrollLeft, width, onSeekStart }: { zoom: number; fps: number; scrollLeft: number; width: number; onSeekStart: (e: React.PointerEvent) => void }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useLayoutEffect(() => {
    const c = ref.current;
    if (!c) return;
    const dpr = window.devicePixelRatio || 1;
    c.width = Math.max(1, Math.round(width * dpr));
    c.height = RULER_H * dpr;
    c.style.width = width + 'px';
    c.style.height = RULER_H + 'px';
    const x = c.getContext('2d')!;
    x.scale(dpr, dpr);
    x.clearRect(0, 0, width, RULER_H);
    const { major, minor } = tickSpacing(zoom, fps);
    const t0 = scrollLeft / zoom;
    const t1 = (scrollLeft + width) / zoom;
    x.strokeStyle = '#4a4b53';
    x.fillStyle = '#8b8d96';
    x.font = '10px "JetBrains Mono", monospace';
    x.textBaseline = 'top';
    x.beginPath();
    for (let i = Math.floor(t0 / minor); i * minor <= t1; i++) {
      const t = i * minor;
      const px = Math.round(t * zoom - scrollLeft) + 0.5;
      const isMajor = Math.abs(t / major - Math.round(t / major)) < 1e-6;
      x.moveTo(px, isMajor ? 12 : 19);
      x.lineTo(px, RULER_H);
      if (isMajor) x.fillText(rulerLabel(t, major, fps), px + 3, 3);
    }
    x.stroke();
  }, [zoom, fps, scrollLeft, width]);
  return (
    <div className="ruler" onPointerDown={onSeekStart} aria-label="Time ruler: click or drag to move the playhead">
      <canvas ref={ref} style={{ left: scrollLeft }} />
    </div>
  );
}

/** The cover at the start of the main track: a small picture of it that opens the cover editor. */
function CoverButton() {
  const url = useCoverPicture(64);
  const set = useEditor((s) => !!s.project.cover);
  return (
    <button className={'tl-cover' + (set ? ' set' : '')} aria-label="Edit cover" title="Edit cover" onClick={openCover} style={{ backgroundImage: url ? `url(${url})` : undefined }}>
      <span>Cover</span>
    </button>
  );
}

function TrackHead({ row, index, counts }: { row: Row; index: number; counts: { overlay: number; audio: number; effect: number } }) {
  const t = row.track;
  void index;
  // A track that holds only captions is called that.
  const captions = useEditor((s) => s.project.clips.some((c) => c.trackId === t.id) && s.project.clips.every((c) => c.trackId !== t.id || !!c.caption));
  const label =
    t.kind === 'main' ? 'Main' : captions ? 'Captions' : t.kind === 'overlay' ? `Overlay ${counts.overlay}` : t.kind === 'effect' ? `Effect ${counts.effect}` : `Audio ${counts.audio}`;
  const Icon = t.kind === 'main' ? IconVideoTrack : t.kind === 'overlay' ? IconLayers : t.kind === 'effect' ? IconEffects : IconAudio;
  const toggle = (k: 'locked' | 'hidden' | 'muted') =>
    edit((d) => {
      const tr = d.tracks.find((x) => x.id === t.id);
      if (tr) tr[k] = !tr[k];
    });
  return (
    <div className="tl-head" style={{ top: row.y, height: row.h }}>
      {t.kind === 'main' && <CoverButton />}
      <span className="label">
        <Icon size={14} /> {label}
      </span>
      <button className={'icon-btn' + (t.locked ? ' active' : '')} aria-pressed={t.locked} aria-label={t.locked ? `Unlock ${label}` : `Lock ${label}`} title={t.locked ? 'Unlock track' : 'Lock track'} onClick={() => toggle('locked')}>
        {t.locked ? <IconLock size={14} /> : <IconUnlock size={14} />}
      </button>
      {t.kind !== 'audio' && (
        <button className={'icon-btn' + (t.hidden ? ' active' : '')} aria-pressed={t.hidden} aria-label={t.hidden ? `Show ${label}` : `Hide ${label}`} title={t.hidden ? 'Show track' : 'Hide track'} onClick={() => toggle('hidden')}>
          {t.hidden ? <IconEyeOff size={14} /> : <IconEye size={14} />}
        </button>
      )}
      {t.kind !== 'overlay' && t.kind !== 'effect' && (
        <button className={'icon-btn' + (t.muted ? ' active' : '')} aria-pressed={t.muted} aria-label={t.muted ? `Unmute ${label}` : `Mute ${label}`} title={t.muted ? 'Unmute track' : 'Mute track'} onClick={() => toggle('muted')}>
          {t.muted ? <IconMute size={14} /> : <IconVolume size={14} />}
        </button>
      )}
    </div>
  );
}

interface DragState {
  id: string;
  part: 'body' | 'l' | 'r';
  x0: number;
  y0: number;
  origStart: number;
  origEnd: number;
  origTrack: string;
  moved: boolean;
  /** Set when several selected clips move together. */
  group?: string[];
}

/** Runs fn if this finger lifts without moving (a tap); a finger that moves is panning, and the browser takes it. */
function onTap(e: React.PointerEvent, fn: () => void) {
  const x0 = e.clientX;
  const y0 = e.clientY;
  const id = e.pointerId;
  const end = (ev: PointerEvent) => {
    if (ev.pointerId !== id) return;
    window.removeEventListener('pointerup', end);
    window.removeEventListener('pointercancel', end);
    if (ev.type === 'pointerup' && Math.hypot(ev.clientX - x0, ev.clientY - y0) < 10) fn();
  };
  window.addEventListener('pointerup', end);
  window.addEventListener('pointercancel', end);
}

export function Timeline() {
  useKeymapVersion(); // tooltips show the person's own keys
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  const zoom = useEditor((s) => s.zoom);
  const snapping = useEditor((s) => s.snapping);
  const canUndo = useEditor((s) => s.canUndo);
  const canRedo = useEditor((s) => s.canRedo);
  const snapGuide = useEditor((s) => s.snapGuide);
  const transitionSel = useEditor((s) => s.transitionSel);
  const markerSel = useEditor((s) => s.markerSel);
  const [dropCut, setDropCut] = useState<string | null>(null);
  const [dropClip, setDropClip] = useState<string | null>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const headsRef = useRef<HTMLDivElement>(null);
  const playheadRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ left: 0, top: 0, width: 800, height: 300 });
  // Clips are drawn only within a screen's width either side of what is in view, in coarse steps, so a long
  // timeline stays quick and scrolling redraws clips only when the band moves.
  const BAND = 512;
  const band = useMemo(
    () => ({ l: Math.floor((view.left - view.width) / BAND) * BAND, r: Math.ceil((view.left + 2 * view.width) / BAND) * BAND }),
    [view.left, view.width],
  );
  const [dropTarget, setDropTarget] = useState<{ target: DropTarget; t: number } | null>(null);
  const drag = useRef<DragState | null>(null);
  const [draggingId, setDraggingId] = useState<string | null>(null);

  const { rows, height } = layoutRows(project);
  const duration = projectDuration(project);
  const contentW = Math.max(view.width, (duration + Math.max(20, view.width / zoom / 2)) * zoom);
  const contentH = Math.max(view.height - RULER_H, height);

  // Track counters for labels: Overlay 1 and Effect 1 are the ones nearest main.
  const mi = project.tracks.findIndex((t) => t.kind === 'main');
  const counts = rows.map((r, i) => {
    const between = (kind: string) => project.tracks.filter((x, j) => x.kind === kind && j >= i && j < mi).length;
    return { overlay: between('overlay'), effect: between('effect'), audio: i > mi ? i - mi : 0 };
  });

  // ---------- view tracking ----------
  useEffect(() => {
    const el = scrollRef.current!;
    let raf = 0;
    const read = () => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => {
        setView({ left: el.scrollLeft, top: el.scrollTop, width: el.clientWidth, height: el.clientHeight });
        if (headsRef.current) headsRef.current.style.transform = `translateY(${RULER_H - el.scrollTop}px)`;
      });
    };
    read();
    el.addEventListener('scroll', read, { passive: true });
    const ro = new ResizeObserver(read);
    ro.observe(el);
    return () => {
      el.removeEventListener('scroll', read);
      ro.disconnect();
    };
  }, []);

  // ---------- playhead ----------
  useEffect(() => {
    const place = (t: number) => {
      const el = playheadRef.current;
      const sc = scrollRef.current;
      if (!el || !sc) return;
      const z = editor.get().zoom;
      const x = t * z;
      el.style.transform = `translateX(${x}px)`;
      if (editor.get().playing) {
        const right = sc.scrollLeft + sc.clientWidth;
        if (x > right - 40 || x < sc.scrollLeft) sc.scrollLeft = Math.max(0, x - 60);
      }
    };
    place(getPlayhead());
    return onPlayhead(place);
  }, []);
  useEffect(() => {
    if (playheadRef.current) playheadRef.current.style.transform = `translateX(${getPlayhead() * zoom}px)`;
  }, [zoom]);

  // ---------- preview axis ----------
  const skimRef = useRef<HTMLDivElement>(null);
  const skimOn = useSkimOn();
  useEffect(() => {
    const place = (t: number | null) => {
      const el = skimRef.current;
      if (!el) return;
      if (t === null) {
        el.style.display = 'none';
        return;
      }
      el.style.display = 'block';
      el.style.transform = `translateX(${t * editor.get().zoom}px)`;
    };
    place(getSkim());
    return onSkim(place);
  }, [zoom]);
  useEffect(() => () => setSkim(null), []);
  const onSkimMove = useCallback((e: React.PointerEvent) => {
    if (!skimOn || e.pointerType === 'touch' || e.buttons !== 0 || editor.get().playing) return;
    const p = editor.get().project;
    const d = projectDuration(p);
    if (d <= 0) return setSkim(null);
    const el = scrollRef.current!;
    const r = el.getBoundingClientRect();
    const raw = (e.clientX - r.left + el.scrollLeft) / editor.get().zoom;
    if (raw > d) return setSkim(null);
    setSkim(Math.min(Math.floor(raw * p.fps + 1e-6) / p.fps, Math.max(0, d - 1 / p.fps)));
  }, [skimOn]);

  const timeAtClientX = useCallback((clientX: number) => {
    const el = scrollRef.current!;
    const r = el.getBoundingClientRect();
    return Math.max(0, (clientX - r.left + el.scrollLeft) / editor.get().zoom);
  }, []);

  // The split tool's cut line follows the pointer over clips, on the frame (or snap point) a click would cut at.
  const tool = useTool();
  const bladeRef = useRef<HTMLDivElement>(null);
  const hideBlade = useCallback(() => {
    if (bladeRef.current) bladeRef.current.style.display = 'none';
  }, []);
  const onBladeMove = useCallback(
    (e: React.PointerEvent) => {
      const el = bladeRef.current;
      if (!el) return;
      if (getTool() !== 'split' || e.buttons !== 0 || !(e.target as HTMLElement).closest('[data-clip]')) return hideBlade();
      const t = bladeAt(timeAtClientX(e.clientX));
      el.style.display = 'block';
      el.style.transform = `translateX(${t * editor.get().zoom}px)`;
      el.dataset.t = String(t);
    },
    [timeAtClientX, hideBlade],
  );
  useEffect(() => {
    if (tool !== 'split') hideBlade();
  }, [tool, hideBlade]);
  const yAtClientY = useCallback((clientY: number) => {
    const el = scrollRef.current!;
    const r = el.getBoundingClientRect();
    return clientY - r.top + el.scrollTop - RULER_H;
  }, []);

  // ---------- zoom ----------
  const setZoom = useCallback((z: number, anchorClientX?: number) => {
    const el = scrollRef.current!;
    const old = editor.get().zoom;
    const nz = Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, z));
    const r = el.getBoundingClientRect();
    const ax = anchorClientX !== undefined ? anchorClientX - r.left : getPlayhead() * old - el.scrollLeft;
    const tAnchor = (el.scrollLeft + ax) / old;
    editor.set({ zoom: nz });
    requestAnimationFrame(() => {
      el.scrollLeft = Math.max(0, tAnchor * nz - ax);
    });
  }, []);

  const fit = useCallback(() => {
    const el = scrollRef.current!;
    const d = projectDuration(editor.get().project);
    if (d <= 0) return;
    editor.set({ zoom: Math.min(MAX_ZOOM, Math.max(MIN_ZOOM, (el.clientWidth - 60) / d)) });
    requestAnimationFrame(() => (el.scrollLeft = 0));
  }, []);

  useEffect(() => {
    const el = scrollRef.current!;
    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        setZoom(editor.get().zoom * Math.exp(-e.deltaY * 0.004), e.clientX);
      } else if (e.shiftKey && Math.abs(e.deltaX) < Math.abs(e.deltaY)) {
        e.preventDefault();
        el.scrollLeft += e.deltaY;
      }
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    // Two fingers pinch the timeline in and out around the point between them.
    let pinch: { d: number; z: number } | null = null;
    const gap = (t: TouchList) => Math.hypot(t[0]!.clientX - t[1]!.clientX, t[0]!.clientY - t[1]!.clientY);
    const mid = (t: TouchList) => (t[0]!.clientX + t[1]!.clientX) / 2;
    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) pinch = { d: Math.max(1, gap(e.touches)), z: editor.get().zoom };
    };
    const onTouchMove = (e: TouchEvent) => {
      if (!pinch || e.touches.length !== 2) return;
      e.preventDefault();
      setZoom(pinch.z * (gap(e.touches) / pinch.d), mid(e.touches));
    };
    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) pinch = null;
    };
    el.addEventListener('touchstart', onTouchStart, { passive: true });
    el.addEventListener('touchmove', onTouchMove, { passive: false });
    el.addEventListener('touchend', onTouchEnd);
    el.addEventListener('touchcancel', onTouchEnd);
    timelineCommands.zoomIn = () => setZoom(editor.get().zoom * 1.4);
    timelineCommands.zoomOut = () => setZoom(editor.get().zoom / 1.4);
    timelineCommands.fit = () => fit();
    return () => {
      el.removeEventListener('wheel', onWheel);
      el.removeEventListener('touchstart', onTouchStart);
      el.removeEventListener('touchmove', onTouchMove);
      el.removeEventListener('touchend', onTouchEnd);
      el.removeEventListener('touchcancel', onTouchEnd);
      timelineCommands.zoomIn = timelineCommands.zoomOut = timelineCommands.fit = undefined;
    };
  }, [setZoom, fit]);

  // Fit the whole project the first time something lands on an empty timeline.
  const hadClips = useRef(project.clips.length > 0);
  useEffect(() => {
    if (!hadClips.current && project.clips.length > 0) {
      hadClips.current = true;
      fit();
    }
    if (project.clips.length === 0) hadClips.current = false;
  }, [project.clips.length, fit]);

  // ---------- seeking ----------
  const startSeek = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const wasPlaying = editor.get().playing;
    player.pause();
    // The playhead always rests on a whole frame, so a cut made there is frame-exact.
    const at = (x: number) => toFrame(timeAtClientX(x), editor.get().project.fps);
    player.seek(at(e.clientX));
    const move = (ev: PointerEvent) => player.seek(at(ev.clientX));
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (wasPlaying) player.play();
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ---------- selection box ----------
  const [marquee, setMarquee] = useState<{ x0: number; y0: number; x1: number; y1: number } | null>(null);
  const startMarquee = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    // A finger on empty timeline pans it; a tap there clears the selection.
    if (e.pointerType === 'touch') {
      onTap(e, () => {
        select([]);
        selectMarker(null);
      });
      return;
    }
    e.preventDefault();
    const add = e.shiftKey || e.ctrlKey || e.metaKey;
    const base = add ? editor.get().selection : [];
    if (!add) select([]);
    selectMarker(null);
    const x0 = timeAtClientX(e.clientX) * editor.get().zoom;
    const y0 = yAtClientY(e.clientY);
    const cx = e.clientX;
    const cy = e.clientY;
    let boxing = false;
    const move = (ev: PointerEvent) => {
      if (!boxing && Math.abs(ev.clientX - cx) < 4 && Math.abs(ev.clientY - cy) < 4) return;
      boxing = true;
      const x1 = timeAtClientX(ev.clientX) * editor.get().zoom;
      const y1 = yAtClientY(ev.clientY);
      setMarquee({ x0, y0, x1, y1 });
      const p = editor.get().project;
      const z = editor.get().zoom;
      const lo = Math.min(y0, y1);
      const hi = Math.max(y0, y1);
      const ids = layoutRows(p)
        .rows.filter((r) => !r.track.locked && r.y < hi && r.y + r.h > lo)
        .map((r) => r.track.id);
      const hit = clipsInRange(p, x0 / z, x1 / z, ids).map((c) => c.id);
      editor.set({ selection: [...new Set([...base, ...hit])], inspectorTab: '', transitionSel: null });
    };
    const up = (ev: PointerEvent) => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      setMarquee(null);
      if (!boxing) {
        player.pause();
        player.seek(toFrame(timeAtClientX(ev.clientX), editor.get().project.fps));
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  // ---------- clip dragging and trimming ----------
  const snapThreshold = () => 8 / editor.get().zoom;
  const onFrame = (t: number) => toFrame(t, editor.get().project.fps);

  const onClipPointerDown = useCallback(
    (e: React.PointerEvent, clip: Clip, part: 'body' | 'l' | 'r') => {
      if (e.button !== 0) return;
      e.stopPropagation();
      if (getTool() === 'split') {
        bladeCut(clip.id, bladeAt(timeAtClientX(e.clientX)), e.shiftKey);
        return;
      }
      const p = editor.get().project;
      const track = p.tracks.find((t) => t.id === clip.trackId);
      const sel = editor.get().selection;
      // A finger on a clip that isn't picked yet may be panning the timeline: it picks the clip only on a tap.
      // Once picked, the clip takes the finger (see .clip.sel in the styles) and moves or trims as with a mouse.
      if (e.pointerType === 'touch' && !(sel.length === 1 && sel[0] === clip.id)) {
        onTap(e, () => select([clip.id]));
        return;
      }
      if (e.shiftKey || e.ctrlKey || e.metaKey) {
        select(sel.includes(clip.id) ? sel.filter((x) => x !== clip.id) : [...sel, clip.id]);
        return;
      }
      const groupDrag = part === 'body' && sel.length > 1 && sel.includes(clip.id);
      if (!groupDrag && (!sel.includes(clip.id) || sel.length > 1)) select([clip.id]);
      if (track?.locked) return;
      const members = groupDrag ? p.clips.filter((c) => sel.includes(c.id)) : [];
      drag.current = {
        id: clip.id,
        part,
        x0: e.clientX,
        y0: e.clientY,
        origStart: groupDrag ? Math.min(...members.map((c) => c.start)) : clip.start,
        origEnd: groupDrag ? Math.max(...members.map(clipEnd)) : clipEnd(clip),
        origTrack: clip.trackId,
        moved: false,
        group: groupDrag ? sel.slice() : undefined,
      };
      (e.target as HTMLElement).setPointerCapture?.(e.pointerId);
      const move = (ev: PointerEvent) => {
        const d = drag.current;
        if (!d) return;
        const dx = ev.clientX - d.x0;
        const dy = ev.clientY - d.y0;
        if (!d.moved) {
          if (Math.abs(dx) < 3 && Math.abs(dy) < 3) return;
          d.moved = true;
          beginGesture();
          setDraggingId(d.id);
        }
        const z = editor.get().zoom;
        const ph = getPlayhead();
        const useSnap = editor.get().snapping && !ev.altKey;
        if (d.group) {
          const group = d.group;
          let delta = Math.max(-d.origStart, dx / z);
          let guide: number | null = null;
          if (useSnap) {
            const pts = snapPoints(editor.get().project, group, ph);
            const a = snap(d.origStart + delta, pts, snapThreshold());
            const b = snap(d.origEnd + delta, pts, snapThreshold());
            if (a.to !== undefined && (b.to === undefined || Math.abs(a.t - (d.origStart + delta)) <= Math.abs(b.t - (d.origEnd + delta)))) {
              delta = a.t - d.origStart;
              guide = a.to;
            } else if (b.to !== undefined) {
              delta = b.t - d.origEnd;
              guide = b.to;
            }
          }
          // Clips start on whole frames, so cuts and exports land exactly on a frame.
          delta = Math.max(-d.origStart, onFrame(d.origStart + delta) - d.origStart);
          gestureUpdate((draft) => moveClips(draft, group, delta));
          editor.set({ snapGuide: guide });
        } else if (d.part === 'body') {
          const len = d.origEnd - d.origStart;
          let start = Math.max(0, d.origStart + dx / z);
          let guide: number | null = null;
          if (useSnap) {
            const pts = snapPoints(editor.get().project, [d.id], ph);
            const a = snap(start, pts, snapThreshold());
            const b = snap(start + len, pts, snapThreshold());
            if (a.to !== undefined && (b.to === undefined || Math.abs(a.t - start) <= Math.abs(b.t - (start + len)))) {
              start = a.t;
              guide = a.to;
            } else if (b.to !== undefined) {
              start = b.t - len;
              guide = b.to;
            }
          }
          start = Math.max(0, onFrame(start));
          const target = targetAt(layoutRows(editor.get().project).rows, yAtClientY(ev.clientY));
          gestureUpdate((draft) => {
            const c = clipById(draft, d.id);
            if (!c) return false;
            let trackId = d.origTrack;
            if (target.kind === 'track') trackId = target.trackId;
            else if (target.kind === 'new-overlay' && freeKindFor(c.kind) === 'overlay') trackId = addTrack(draft, 'overlay').id;
            else if (target.kind === 'new-overlay' && freeKindFor(c.kind) === 'effect') trackId = addTrack(draft, 'effect').id;
            else if (target.kind === 'new-audio' && freeKindFor(c.kind) === 'audio') trackId = addTrack(draft, 'audio').id;
            const tr = draft.tracks.find((t) => t.id === trackId);
            if (!tr || tr.locked) trackId = d.origTrack;
            if (!moveClip(draft, d.id, start, trackId)) moveClip(draft, d.id, start, d.origTrack);
          });
          editor.set({ snapGuide: guide });
        } else {
          const edge = d.part === 'l' ? 'start' : 'end';
          let time = (edge === 'start' ? d.origStart : d.origEnd) + dx / z;
          let guide: number | null = null;
          if (useSnap) {
            const s = snap(time, snapPoints(editor.get().project, [d.id], ph), snapThreshold());
            time = s.t;
            guide = s.to ?? null;
          }
          time = onFrame(time);
          gestureUpdate((draft) => trimClip(draft, d.id, edge, time, mediaDuration));
          editor.set({ snapGuide: guide });
        }
      };
      const up = (ev: PointerEvent) => {
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('keydown', esc);
        const d = drag.current;
        drag.current = null;
        setDraggingId(null);
        if (d?.moved) endGesture();
        else if (d && d.part === 'body') {
          // A click on one clip of a group picks just that clip.
          if (d.group) select([d.id]);
          // A plain click on a clip also moves the playhead there, as in most editors.
          player.seek(onFrame(timeAtClientX(ev.clientX)));
        }
      };
      const esc = (ev: KeyboardEvent) => {
        if (ev.key !== 'Escape') return;
        cancelGesture();
        drag.current = null;
        setDraggingId(null);
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
        window.removeEventListener('keydown', esc);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
      window.addEventListener('keydown', esc);
    },
    [timeAtClientX, yAtClientY],
  );

  // ---------- drop from the asset panel or from the desktop ----------
  const dropTime = (clientX: number, payload: DragPayload | null) => {
    let t = timeAtClientX(clientX);
    if ((payload?.type === 'media' || payload?.type === 'stock') && editor.get().snapping) {
      const s = snap(t, snapPoints(editor.get().project, [], getPlayhead()), snapThreshold());
      t = s.t;
    }
    return Math.max(0, onFrame(t));
  };
  const onDragOver = (e: React.DragEvent) => {
    const payload = currentDrag();
    const files = e.dataTransfer.types.includes('Files');
    if (!payload && !files) return;
    if (payload?.type === 'media' && e.altKey) {
      // Alt held over a clip: the file will replace that clip's media.
      const id = replaceClipAt(e.clientX, e.clientY, payload.kind);
      setDropClip(id);
      setDropTarget(null);
      if (id) {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'copy';
      }
      return;
    }
    if (payload?.type === 'filter') {
      const id = gradeClipAt(e.clientX, e.clientY);
      setDropClip(id);
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      // Over a clip the filter goes on that clip; anywhere else it becomes a filter layer.
      setDropTarget(id ? null : { target: targetAt(rows, yAtClientY(e.clientY)), t: dropTime(e.clientX, payload) });
      return;
    }
    if (payload?.type === 'transition') {
      const cut = nearestCut(editor.get().project, timeAtClientX(e.clientX));
      setDropTarget(null);
      setDropCut(cut?.a.id ?? null);
      if (!cut) return;
      e.preventDefault();
      e.dataTransfer.dropEffect = 'copy';
      return;
    }
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    if (dropClip) setDropClip(null);
    const target = targetAt(rows, yAtClientY(e.clientY));
    setDropTarget({ target, t: dropTime(e.clientX, payload) });
  };
  const onDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    const payload = currentDrag();
    endDrag();
    if (payload?.type === 'media' && e.altKey) {
      const id = replaceClipAt(e.clientX, e.clientY, payload.kind);
      setDropClip(null);
      setDropTarget(null);
      if (id) startReplace(id, payload.id);
      return;
    }
    if (payload?.type === 'filter') {
      const id = gradeClipAt(e.clientX, e.clientY);
      setDropClip(null);
      if (id) {
        applyFilter(payload.id, id);
        return;
      }
    }
    if (payload?.type === 'transition') {
      const cut = nearestCut(editor.get().project, timeAtClientX(e.clientX));
      setDropCut(null);
      if (cut) applyTransition(payload.id, cut.a.id);
      return;
    }
    const target = targetAt(rows, yAtClientY(e.clientY));
    const t = dropTime(e.clientX, payload);
    setDropTarget(null);
    if (!payload && e.dataTransfer.files.length) {
      const assets = await importFiles([...e.dataTransfer.files]);
      let at = t;
      for (const a of assets) {
        placePayload({ type: 'media', id: a.id, kind: a.kind, duration: clipLength(a) }, target, at);
        at += clipLength(a);
      }
      return;
    }
    if (payload) placePayload(payload, target, t);
  };

  const placePayload = (payload: DragPayload, target: DropTarget, t: number) => {
    if (payload.type === 'transition') return;
    if (payload.type === 'effect' || payload.type === 'filter') {
      // Layers go on an effect track: the one dropped on if it is one, else the first free one.
      let trackId: string | undefined;
      if (target.kind === 'track' && editor.get().project.tracks.find((x) => x.id === target.trackId)?.kind === 'effect') trackId = target.trackId;
      if (payload.type === 'effect') addEffect(payload.id, t, trackId);
      else addFilterLayer(payload.id, t, trackId);
      return;
    }
    if (payload.type === 'sfx' || payload.type === 'music') {
      const tracks = editor.get().project.tracks;
      const onTrack = target.kind === 'track' && tracks.find((x) => x.id === target.trackId)?.kind === 'audio' ? target.trackId : undefined;
      const place = { trackId: onTrack, newTrack: target.kind === 'new-audio' };
      if (payload.type === 'sfx') void addSfx(payload.id, t, place);
      else void addMusic(payload.id, t, place);
      return;
    }
    if (payload.type === 'stock') {
      const tracks = editor.get().project.tracks;
      const tk = target.kind === 'track' ? tracks.find((x) => x.id === target.trackId) : undefined;
      if (tk && tk.kind !== 'main' && tk.kind !== 'overlay') return;
      void addStock(payload.id, t, { trackId: tk?.id, newOverlay: target.kind === 'new-overlay', toMain: tk ? tk.kind === 'main' : undefined });
      return;
    }
    if (payload.type === 'visualizer') {
      const tracks = editor.get().project.tracks;
      const onTrack = target.kind === 'track' && tracks.find((x) => x.id === target.trackId)?.kind === 'overlay' ? target.trackId : undefined;
      addVisualizer(payload.style, { at: t, trackId: onTrack, newTrack: target.kind === 'new-overlay' });
      return;
    }
    if (payload.type === 'sticker' || payload.type === 'textTemplate') {
      const tracks = editor.get().project.tracks;
      const onTrack = target.kind === 'track' && tracks.find((x) => x.id === target.trackId)?.kind === 'overlay' ? target.trackId : undefined;
      const place = { trackId: onTrack, newTrack: target.kind === 'new-overlay' };
      if (payload.type === 'sticker') addSticker(payload.id, t, place);
      else addTextTemplate(payload.id, t, place);
      return;
    }
    let clip: Clip;
    if (payload.type === 'media') {
      const m = getMedia(payload.id);
      if (!m) return;
      clip = createClip(payload.kind, { name: m.asset.name, mediaId: payload.id, duration: wholeFrames(payload.duration, editor.get().project.fps), inPoint: payload.inPoint ?? 0 });
    } else if (payload.type === 'text') {
      clip = createClip('text', { name: payload.style.content?.split('\n')[0] ?? 'Text', text: payload.style, duration: prefs().text });
    } else {
      clip = createClip('color', { color: payload.color, duration: prefs().text });
    }
    edit((d: Project) => {
      const kind = freeKindFor(clip.kind);
      let trackId: string | undefined;
      if (target.kind === 'track') trackId = target.trackId;
      else if (target.kind === 'new-overlay' && kind === 'overlay') trackId = addTrack(d, 'overlay').id;
      else if (target.kind === 'new-audio' && kind === 'audio') trackId = addTrack(d, 'audio').id;
      const main = d.tracks.find((x) => x.kind === 'main')!;
      addClip(d, clip, { at: t, trackId, toMain: trackId === main.id || (trackId === undefined && target.kind !== 'new-overlay') });
    }, [clip.id]);
  };

  // ---------- render ----------
  const selected = new Set(selection);
  const dropRow = dropTarget?.target.kind === 'track' ? (dropTarget.target as { trackId: string }).trackId : null;
  const empty = project.clips.length === 0;
  const recording = useRec((s) => s.phase !== 'idle');
  const canSeparateNow = canSeparate(soundClipAt(project, getPlayhead(), 'video'));
  const mainMagnet = magnetOn(project);
  const linked = linkOn(project);
  const reversing = useReverseJob((s) => s.phase === 'working');
  const selClip = selection.length === 1 ? project.clips.find((c) => c.id === selection[0]) : undefined;
  const reverseLabel = selClip?.reversed ? 'Play forwards' : 'Reverse';

  return (
    <section className="timeline" aria-label="Timeline">
      <div className="tl-toolbar">
        <div className="tool-pick" role="group" aria-label="Timeline tool">
          <button
            className={'icon-btn' + (tool === 'select' ? ' on' : '')}
            aria-pressed={tool === 'select'}
            aria-label="Select tool"
            title={withKeys('Select: pick, move and trim clips', 'tool-select')}
            onClick={() => setTool('select')}
          >
            <IconPointer />
          </button>
          <button
            className={'icon-btn' + (tool === 'split' ? ' on' : '')}
            aria-pressed={tool === 'split'}
            aria-label="Split tool"
            title={withKeys('Split tool: click a clip to cut it there (Shift cuts every track)', 'tool-split')}
            onClick={() => setTool('split')}
          >
            <IconBlade />
          </button>
        </div>
        <span className="sep" />
        <button className="icon-btn" disabled={!canUndo} onClick={undo} aria-label="Undo" title={withKeys('Undo', 'undo')}>
          <IconUndo />
        </button>
        <button className="icon-btn" disabled={!canRedo} onClick={redo} aria-label="Redo" title={withKeys('Redo', 'redo')}>
          <IconRedo />
        </button>
        <span className="sep" />
        <button className="icon-btn" onClick={splitAtPlayhead} disabled={empty} aria-label="Split" title={withKeys('Split at the playhead', 'split')}>
          <IconSplit />
        </button>
        <button className="icon-btn" onClick={() => deleteToPlayhead('left')} disabled={empty} aria-label="Delete left" title={withKeys('Delete the part before the playhead', 'del-left')}>
          <IconDeleteLeft />
        </button>
        <button className="icon-btn" onClick={() => deleteToPlayhead('right')} disabled={empty} aria-label="Delete right" title={withKeys('Delete the part after the playhead', 'del-right')}>
          <IconDeleteRight />
        </button>
        <button className="icon-btn" onClick={deleteSelection} disabled={!selection.length && !transitionSel && !markerSel} aria-label="Delete" title={withKeys('Delete', 'delete') + '. Shift Del closes the gap'}>
          <IconTrash />
        </button>
        <button className="icon-btn" onClick={duplicateSelection} disabled={!selection.length} aria-label="Duplicate" title={withKeys('Duplicate', 'duplicate')}>
          <IconCopy />
        </button>
        <button className="icon-btn" onClick={() => void createCompound()} disabled={selection.length < 2} aria-label="Make compound clip" title={withKeys('Put the selected clips in one compound clip', 'compound')}>
          <IconCompound />
        </button>
        <button className="icon-btn" onClick={() => void breakApartCompound()} disabled={selClip?.kind !== 'compound'} aria-label="Break apart" title={withKeys('Put the compound clip’s contents back on the timeline', 'uncompound')}>
          <IconUncompound />
        </button>
        <span className="sep" />
        <button className="icon-btn" onClick={() => void freezeFrame()} disabled={empty} aria-label="Freeze frame" title={withKeys('Freeze the frame under the playhead for 3 seconds', 'freeze')}>
          <IconFreeze />
        </button>
        <button
          className={'icon-btn' + (reversing ? ' busy-btn' : '')}
          onClick={() => void toggleReverse()}
          disabled={empty || reversing}
          aria-label={reverseLabel}
          title={reverseLabel}
        >
          <IconReverse />
        </button>
        {reversing && (
          <button className="btn small" onClick={stopReverse} aria-label="Stop reversing">
            Stop
          </button>
        )}
        <button className="icon-btn" onClick={openCrop} disabled={empty} aria-label="Crop" title={withKeys('Crop the selected video or photo', 'crop')}>
          <IconCrop />
        </button>
        <button className="icon-btn" onClick={() => flipSelection('h')} disabled={empty} aria-label="Mirror" title={withKeys('Mirror the selected clip left to right', 'mirror')}>
          <IconMirror />
        </button>
        <button className="icon-btn" onClick={rotateSelection} disabled={empty} aria-label="Rotate 90°" title={withKeys('Turn the selected clip a quarter turn', 'rotate')}>
          <IconRotate />
        </button>
        <button className="icon-btn" onClick={addMarkerAtPlayhead} disabled={empty} aria-label="Add marker" title={withKeys('Add a marker at the playhead', 'marker')}>
          <IconMarker />
        </button>
        <span className="sep" />
        <button className="icon-btn" onClick={() => separateAudio()} disabled={!canSeparateNow} aria-label="Separate audio" title={withKeys("Separate the video's sound onto its own track", 'separate')}>
          <IconSeparate />
        </button>
        <button className="icon-btn" onClick={toggleBeatAtPlayhead} disabled={empty} aria-label="Mark beat" title="Mark a beat at the playhead (M)">
          <IconBeat />
        </button>
        <BeatSyncButton disabled={empty} />
        <button className={'icon-btn' + (recording ? ' rec' : '')} onClick={() => void startVoiceover()} disabled={recording} aria-label="Record voice-over" title="Record a voice-over from the playhead">
          <IconMic />
        </button>
        <div className="grow" />
        <button
          className={'icon-btn' + (mainMagnet ? ' on' : '')}
          aria-pressed={mainMagnet}
          aria-label="Main track magnet"
          title={mainMagnet ? 'Main track magnet on: clips on the main track close up' : 'Main track magnet off: the main track keeps gaps'}
          onClick={toggleMainMagnet}
        >
          <IconMainMagnet />
        </button>
        <button
          className={'icon-btn' + (linked ? ' on' : '')}
          aria-pressed={linked}
          aria-label="Link clips to the main track"
          title={linked ? 'Linked clips on: text, overlays and sound move with the main clip they sit on' : 'Linked clips off: clips on other tracks stay put when the main track changes'}
          onClick={toggleLinkClips}
        >
          <IconLink />
        </button>
        <button
          className={'icon-btn' + (skimOn ? ' on' : '')}
          aria-pressed={skimOn}
          aria-label="Preview axis"
          title={withKeys(skimOn ? 'Preview axis on: point at the timeline to see that frame without moving the playhead' : 'Preview axis off: the preview shows the playhead only', 'preview-axis')}
          onClick={togglePreviewAxis}
        >
          <IconSkim />
        </button>
        <button
          className={'icon-btn' + (snapping ? ' on' : '')}
          aria-pressed={snapping}
          aria-label="Snapping"
          title={withKeys(snapping ? 'Snapping on (hold Alt while dragging to turn it off)' : 'Snapping off', 'snap')}
          onClick={() => editor.set({ snapping: !snapping })}
        >
          <IconMagnet />
        </button>
        <span className="sep" />
        <div className="zoom">
          <button className="icon-btn" aria-label="Zoom out" title={withKeys('Zoom out', 'zoom-out')} onClick={() => setZoom(zoom / 1.4)}>
            <IconZoomOut size={16} />
          </button>
          <input
            type="range"
            aria-label="Timeline zoom"
            min={0}
            max={1}
            step={0.001}
            value={zoomToSlider(zoom)}
            style={{ ['--fill' as string]: zoomToSlider(zoom) * 100 + '%' }}
            onChange={(e) => setZoom(sliderToZoom(+e.target.value))}
          />
          <button className="icon-btn" aria-label="Zoom in" title={withKeys('Zoom in', 'zoom-in')} onClick={() => setZoom(zoom * 1.4)}>
            <IconZoomIn size={16} />
          </button>
        </div>
        <button className="icon-btn" aria-label="Fit the whole video" title={withKeys('Fit the whole video', 'zoom-fit')} onClick={fit}>
          <IconFit size={16} />
        </button>
      </div>
      <CompoundBar />
      <div className="tl-body">
        <div className="tl-heads">
          <div style={{ height: RULER_H, borderBottom: '1px solid var(--line)', position: 'relative', zIndex: 2, background: 'var(--panel)' }} />
          <div className="tl-heads-inner" ref={headsRef} style={{ top: 0, height: contentH }}>
            {rows.map((r, i) => (
              <TrackHead key={r.track.id} row={r} index={i} counts={counts[i]!} />
            ))}
          </div>
        </div>
        <div
          className={'tl-scroll' + (tool === 'split' ? ' blade-mode' : '')}
          ref={scrollRef}
          onDragOver={onDragOver}
          onDragLeave={(e) => {
            if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) {
              setDropTarget(null);
              setDropCut(null);
              setDropClip(null);
            }
          }}
          onDrop={(e) => void onDrop(e)}
          onPointerMove={(e) => {
            onSkimMove(e);
            onBladeMove(e);
          }}
          onPointerLeave={() => {
            setSkim(null);
            hideBlade();
          }}
          onPointerDownCapture={() => setSkim(null)}
          onContextMenu={(e) => {
            const el = (e.target as HTMLElement).closest('[data-clip]');
            openClipMenu(e, el ? el.getAttribute('data-clip') : null);
          }}
        >
          <div className="tl-canvas" style={{ width: contentW, height: contentH + RULER_H }}>
            <Ruler zoom={zoom} fps={project.fps} scrollLeft={view.left} width={view.width} onSeekStart={startSeek} />
            <Markers project={project} zoom={zoom} selected={markerSel} timeAtClientX={timeAtClientX} lineHeight={contentH + RULER_H} />
            <div
              style={{ position: 'absolute', left: 0, top: RULER_H, width: contentW, height: contentH }}
              onPointerDown={(e) => {
                if (e.target !== e.currentTarget && !(e.target as HTMLElement).classList.contains('track-row')) return;
                startMarquee(e);
              }}
            >
              {rows.map((r) => (
                <div
                  key={r.track.id}
                  className={'track-row' + (r.track.kind === 'main' ? ' main' : '') + (dropRow === r.track.id ? ' drop' : '')}
                  style={{ top: r.y, height: r.h }}
                />
              ))}
              {dropTarget?.target.kind === 'new-overlay' && <div className="track-row drop" style={{ top: 4, height: 22 }} />}
              {dropTarget?.target.kind === 'new-audio' && <div className="track-row drop" style={{ top: height - 36, height: 26 }} />}
              {rows.map((r) =>
                project.clips
                  .filter((c) => c.trackId === r.track.id && (selected.has(c.id) || draggingId === c.id || dropClip === c.id || (c.start * zoom < band.r && (c.start + c.duration) * zoom > band.l)))
                  .map((c) => (
                    <ClipView
                      key={c.id}
                      clip={c}
                      track={r.track}
                      zoom={zoom}
                      y={r.y}
                      h={r.h}
                      selected={selected.has(c.id) || dropClip === c.id}
                      dragging={draggingId === c.id}
                      viewL={band.l}
                      viewR={band.r}
                      onPointerDown={onClipPointerDown}
                    />
                  )),
              )}
              <CutMarks project={project} rows={rows} zoom={zoom} selected={transitionSel} dropCut={dropCut} />
              {dropTarget && <div className="snap-line" style={{ left: dropTarget.t * zoom, background: 'var(--accent)' }} />}
              {snapGuide !== null && <div className="snap-line" style={{ left: snapGuide * zoom }} />}
              {marquee && (
                <div
                  className="marquee"
                  data-testid="marquee"
                  style={{
                    left: Math.min(marquee.x0, marquee.x1),
                    top: Math.min(marquee.y0, marquee.y1),
                    width: Math.abs(marquee.x1 - marquee.x0),
                    height: Math.abs(marquee.y1 - marquee.y0),
                  }}
                />
              )}
              {empty && (
                <div className="tl-empty" style={{ left: 16, top: (rows.find((r) => r.track.kind === 'main')?.y ?? 30) + 20 }}>
                  Drag video, photos, text or music here
                </div>
              )}
            </div>
            <div className="blade-line" ref={bladeRef} data-testid="blade-line" style={{ height: contentH + RULER_H, display: 'none' }} />
            <div className="skim-line" ref={skimRef} data-testid="skim-line" style={{ height: contentH + RULER_H, display: 'none' }} />
            <div className="playhead" ref={playheadRef} style={{ left: 0, height: contentH + RULER_H }}>
              <div
                className="knob"
                onPointerDown={(e) => {
                  e.stopPropagation();
                  startSeek(e);
                }}
              />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
}

/** The clip under a point on the timeline whose media a file of this kind can replace. */
function replaceClipAt(x: number, y: number, kind: MediaKind): string | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const id = (el as HTMLElement).dataset?.clip;
    if (!id) continue;
    const c = clipById(editor.get().project, id);
    return c && replaceable(c) && canReplaceWith(c, kind) ? id : null;
  }
  return null;
}

/** The video or photo clip under a point on the timeline, for dropping a filter on. */
function gradeClipAt(x: number, y: number): string | null {
  for (const el of document.elementsFromPoint(x, y)) {
    const id = (el as HTMLElement).dataset?.clip;
    if (!id) continue;
    const c = clipById(editor.get().project, id);
    return c && (c.kind === 'video' || c.kind === 'image' || c.kind === 'filter') ? id : null;
  }
  return null;
}

/** The transition spans and the buttons that sit on each cut of the main track. */
function CutMarks({ project, rows, zoom, selected, dropCut }: { project: Project; rows: Row[]; zoom: number; selected: string | null; dropCut: string | null }) {
  const main = rows.find((r) => r.track.kind === 'main');
  if (!main) return null;
  const spans = transitionSpans(project);
  const cuts = cutsOf(project);
  const nameOf = (c: Clip) => c.name || c.kind;
  return (
    <>
      {spans.map((s) => (
        <div
          key={'span-' + s.a.id}
          className={'tr-span' + (selected === s.a.id ? ' on' : '')}
          style={{ left: s.start * zoom, width: Math.max(2, s.duration * zoom), top: main.y + 2, height: main.h - 4 }}
          aria-hidden="true"
        />
      ))}
      {cuts.map((c) => {
        const has = !!c.a.transition;
        const on = selected === c.a.id;
        const label = `Transition between ${nameOf(c.a)} and ${nameOf(c.b)}: ${has ? transitionName(c.a.transition!.id) : 'none'}`;
        return (
          <button
            key={'cut-' + c.a.id}
            type="button"
            className={'cut-mark' + (has ? ' has' : '') + (on ? ' on' : '') + (dropCut === c.a.id ? ' drop' : '')}
            style={{ left: c.t * zoom - 10, top: main.y + main.h / 2 - 10 }}
            aria-label={label}
            aria-pressed={on}
            title={has ? transitionName(c.a.transition!.id) : 'Add a transition'}
            data-cut={c.a.id}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              selectTransition(c.a.id);
              editor.set({ assetTab: 'transitions' });
            }}
          >
            <svg viewBox="0 0 20 20" width="14" height="14" aria-hidden="true">
              {has ? (
                <path d="M3 4l7 6-7 6zM17 4l-7 6 7 6z" fill="currentColor" />
              ) : (
                <path d="M3 4l7 6-7 6zM17 4l-7 6 7 6z" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinejoin="round" />
              )}
            </svg>
          </button>
        );
      })}
    </>
  );
}
