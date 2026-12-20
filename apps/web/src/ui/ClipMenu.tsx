import { copyKeyframes, hasKeyClipboard, pasteKeyframes } from '../state/keyClipboard';
import { canSwitchTrack, clipKeyTimes, mainTrack, replaceable } from '@clipora/core';
import { switchSelectionTrack } from '../state/frameActions';
import { openReplace } from '../state/replaceActions';
import { fitToVideo } from '../state/musicFitActions';
import { addVisualizer, hasSound } from '../state/visualizerActions';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { ATTR_GROUPS, attrGroupsOf, canTakeAttr, clipById, type Clip } from '@clipora/core';
import { createStore, useStore } from '../state/createStore';
import { editor, getPlayhead, select } from '../state/editor';
import { canSeparate } from '../state/audioActions';
import { hasClipboard, toggleReverse } from '../state/timelineActions';
import {
  applyPasteAttributes,
  canPasteAttributes,
  closePasteAttributes,
  copyAttributes,
  openPasteAttributes,
  pastableGroups,
  setPicked,
  useAttrs,
} from '../state/attributeActions';
import { isMac, keyCaps, shortcutById } from './shortcuts';

/** The right-click menu: where it opens and the clip it was opened on (none on the empty timeline). */
interface MenuState {
  open: boolean;
  x: number;
  y: number;
  clipId: string | null;
}
const menuStore = createStore<MenuState>({ open: false, x: 0, y: 0, clipId: null });

/**
 * Opens the menu for a right-click. On a clip that isn't selected, the clip is picked first, as in other editors; on
 * a clip that is part of the selection, the menu works on the whole selection.
 */
export function openClipMenu(e: { clientX: number; clientY: number; preventDefault(): void }, clipId: string | null): void {
  e.preventDefault();
  if (clipId && !editor.get().selection.includes(clipId)) select([clipId]);
  menuStore.set({ open: true, x: e.clientX, y: e.clientY, clipId });
}

export function closeClipMenu(): void {
  if (menuStore.get().open) menuStore.set({ open: false });
}

interface Item {
  id: string;
  label: string;
  /** The shortcut whose keys show beside it. */
  keys?: string;
  disabled?: boolean;
  danger?: boolean;
  run: () => void;
}

const run = (id: string) => () => void shortcutById(id)?.run?.(new KeyboardEvent('keydown'));
const keysOf = (id: string) => {
  const s = shortcutById(id);
  return s && s.keys[0] ? keyCaps(s.keys[0]).join(isMac ? '' : '+') : undefined;
};

function clipItems(c: Clip, selected: Clip[]): Item[][] {
  const p = editor.get().project;
  const t = getPlayhead();
  const under = selected.some((x) => t > x.start + 1e-6 && t < x.start + x.duration - 1e-6);
  const picture = c.kind === 'video' || c.kind === 'image';
  const groups: Item[][] = [
    [
      { id: 'cut', label: 'Cut', keys: keysOf('cut'), run: run('cut') },
      { id: 'copy', label: 'Copy', keys: keysOf('copy'), run: run('copy') },
      { id: 'paste', label: 'Paste', keys: keysOf('paste'), disabled: !hasClipboard(), run: run('paste') },
      { id: 'duplicate', label: 'Duplicate', keys: keysOf('duplicate'), run: run('duplicate') },
      { id: 'delete', label: 'Delete', keys: keysOf('delete'), danger: true, run: run('delete') },
    ],
    [
      { id: 'split', label: 'Split at the playhead', keys: keysOf('split'), disabled: !under, run: run('split') },
      { id: 'copy-attrs', label: 'Copy attributes', keys: keysOf('copy-attrs'), disabled: selected.length !== 1, run: () => void copyAttributes(c.id) },
      { id: 'copy-keys', label: 'Copy keyframes', keys: keysOf('copy-keys'), disabled: selected.length !== 1 || !clipKeyTimes(c).length, run: () => void copyKeyframes(c.id) },
      { id: 'paste-keys', label: 'Paste keyframes', keys: keysOf('paste-keys'), disabled: !hasKeyClipboard(), run: () => void pasteKeyframes(selected.map((x) => x.id)) },
      {
        id: 'paste-attrs',
        label: 'Paste attributes…',
        keys: keysOf('paste-attrs'),
        disabled: !canPasteAttributes(selected.map((x) => x.id)),
        run: () => openPasteAttributes(selected.map((x) => x.id)),
      },
    ],
  ];
  const clipTools: Item[] = [];
  if (c.kind === 'video') {
    clipTools.push({ id: 'separate', label: 'Separate audio', keys: keysOf('separate'), disabled: !canSeparate(c), run: run('separate') });
    clipTools.push({ id: 'freeze', label: 'Freeze frame', keys: keysOf('freeze'), disabled: !(t > c.start && t < c.start + c.duration), run: run('freeze') });
    clipTools.push({ id: 'reverse', label: c.reversed ? 'Play forwards again' : 'Reverse', run: () => void toggleReverse() });
  }
  if ((c.kind === 'audio' || (c.kind === 'video' && !!c.mediaId && hasSound(c.mediaId))) && !c.muted) {
    clipTools.push({ id: 'visualizer', label: 'Add visualizer', run: () => addVisualizer('bars', { follow: c.id }) });
  }
  if (c.kind === 'audio' && !c.tts) clipTools.push({ id: 'fit-video', label: 'Fit to the video', disabled: selected.length !== 1, run: () => void fitToVideo(c.id) });
  if (replaceable(c)) clipTools.push({ id: 'replace', label: 'Replace…', disabled: selected.length !== 1, run: () => openReplace(c.id) });
  if (canSwitchTrack(p, c)) {
    const onMain = c.trackId === mainTrack(p).id;
    clipTools.push({ id: 'switch-track', label: onMain ? 'Move to an overlay' : 'Move to the main track', keys: keysOf('switch-track'), run: () => switchSelectionTrack(selected.map((x) => x.id)) });
  }
  if (picture) {
    clipTools.push({ id: 'crop', label: 'Crop', keys: keysOf('crop'), run: run('crop') });
    clipTools.push({ id: 'mirror', label: 'Mirror', keys: keysOf('mirror'), run: run('mirror') });
    clipTools.push({ id: 'rotate', label: 'Rotate 90°', keys: keysOf('rotate'), run: run('rotate') });
  }
  if (clipTools.length) groups.push(clipTools);
  groups.push([
    c.kind === 'compound'
      ? { id: 'uncompound', label: 'Break apart', keys: keysOf('uncompound'), run: run('uncompound') }
      : { id: 'compound', label: 'Make compound clip', keys: keysOf('compound'), run: run('compound') },
  ]);
  return groups;
}

function emptyItems(): Item[][] {
  const p = editor.get().project;
  return [
    [
      { id: 'paste', label: 'Paste at the playhead', keys: keysOf('paste'), disabled: !hasClipboard(), run: run('paste') },
      { id: 'select-all', label: 'Select all', keys: keysOf('select-all'), disabled: !p.clips.length, run: run('select-all') },
    ],
    [
      { id: 'text', label: 'Add text', keys: keysOf('text'), run: run('text') },
      { id: 'marker', label: 'Add marker', keys: keysOf('marker'), run: run('marker') },
    ],
  ];
}

export function ClipMenuHost() {
  const m = useStore(menuStore, (s) => s);
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState({ x: 0, y: 0 });
  useEffect(() => {
    if (!m.open) return;
    const away = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && closeClipMenu();
    const key = (e: KeyboardEvent) => e.key === 'Escape' && (e.stopPropagation(), closeClipMenu());
    const gone = () => closeClipMenu();
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('keydown', key, true);
    window.addEventListener('resize', gone);
    window.addEventListener('blur', gone);
    document.addEventListener('scroll', gone, true);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('keydown', key, true);
      window.removeEventListener('resize', gone);
      window.removeEventListener('blur', gone);
      document.removeEventListener('scroll', gone, true);
    };
  }, [m.open]);
  // Kept inside the window: opened near the right or bottom edge it flips to the other side of the pointer.
  useLayoutEffect(() => {
    if (!m.open || !ref.current) return;
    const r = ref.current.getBoundingClientRect();
    const x = m.x + r.width > window.innerWidth - 4 ? Math.max(4, m.x - r.width) : m.x;
    const y = m.y + r.height > window.innerHeight - 4 ? Math.max(4, m.y - r.height) : m.y;
    setPos({ x, y });
  }, [m.open, m.x, m.y, m.clipId]);
  if (!m.open) return null;
  const p = editor.get().project;
  const c = m.clipId ? clipById(p, m.clipId) : undefined;
  const selected = editor.get().selection.map((id) => clipById(p, id)).filter((x): x is Clip => !!x);
  const groups = c ? clipItems(c, selected.length ? selected : [c]) : emptyItems();
  return (
    <div
      className="menu clip-menu"
      ref={ref}
      role="menu"
      aria-label={c ? `${c.name} menu` : 'Timeline menu'}
      style={{ left: pos.x, top: pos.y }}
      onContextMenu={(e) => e.preventDefault()}
    >
      {groups.map((g, i) => (
        <div key={i} className="clip-menu-group" role="group">
          {g.map((it) => (
            <button
              key={it.id}
              type="button"
              role="menuitem"
              data-item={it.id}
              className={it.danger ? 'danger' : undefined}
              disabled={it.disabled}
              onClick={() => {
                closeClipMenu();
                it.run();
              }}
            >
              <span>{it.label}</span>
              {it.keys && <kbd>{it.keys}</kbd>}
            </button>
          ))}
        </div>
      ))}
    </div>
  );
}

/** Paste attributes: tick what to bring over from the copied clip. */
export function PasteAttributesHost() {
  const dialog = useAttrs((s) => s.dialog);
  const picked = useAttrs((s) => s.picked);
  const copied = useAttrs((s) => s.copied);
  if (!dialog || !copied) return null;
  const offered = pastableGroups(dialog.ids);
  const p = editor.get().project;
  const targets = dialog.ids.map((id) => clipById(p, id)).filter((x): x is Clip => !!x && x.id !== copied.id);
  const has = attrGroupsOf(copied);
  const chosen = offered.filter((g) => picked.includes(g));
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && closePasteAttributes()}>
      <form
        className="modal paste-attrs"
        role="dialog"
        aria-labelledby="pa-title"
        style={{ width: 'min(400px, 92vw)' }}
        onSubmit={(e) => {
          e.preventDefault();
          if (chosen.length) applyPasteAttributes(targets.map((x) => x.id), chosen);
        }}
        onKeyDown={(e) => e.key === 'Escape' && (e.stopPropagation(), closePasteAttributes())}
      >
        <div className="modal-head">
          <h3 id="pa-title">Paste attributes</h3>
        </div>
        <div className="modal-body">
          <p style={{ margin: '2px 0 10px', color: 'var(--text-2)' }}>
            From {copied.name} onto {targets.length === 1 ? targets[0]!.name : `${targets.length} clips`}. What isn't ticked stays as it is.
          </p>
          <div className="paste-attrs-list">
            {ATTR_GROUPS.filter((g) => has.includes(g.id)).map((g) => {
              const can = offered.includes(g.id);
              return (
                <label key={g.id} className={`check-row${can ? "" : " off"}`} title={can ? undefined : 'The picked clips can’t take this'}>
                  <input
                    type="checkbox"
                    aria-label={g.label}
                    disabled={!can}
                    checked={can && picked.includes(g.id)}
                    onChange={(e) => setPicked(g.id, e.target.checked)}
                  />
                  <span>{g.label}</span>
                </label>
              );
            })}
          </div>
          {targets.some((t) => !offered.some((g) => canTakeAttr(t.kind, g))) && (
            <p className="kf-hint">Some picked clips can’t take any of these and stay as they are.</p>
          )}
          <div className="modal-actions">
            <button type="button" className="btn" onClick={closePasteAttributes}>
              Cancel
            </button>
            <button type="submit" className="btn primary" autoFocus disabled={!chosen.length}>
              Paste
            </button>
          </div>
        </div>
      </form>
    </div>
  );
}

