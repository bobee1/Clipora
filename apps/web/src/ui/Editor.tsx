import { toggleBeatAtPlayhead } from '../state/audioActions';
import { useEffect, useRef, useState } from 'react';
import { clipEnd, projectDuration } from '@clipora/core';
import { editor, getPlayhead, redo, select, toast, undo } from '../state/editor';
import { deleteSelection, duplicateSelection, importFiles, saveNow, selectAll, splitAtPlayhead } from '../state/actions';
import { player } from '../engine/player';
import { soundClipAt } from '../state/audioActions';
import {
  addMarkerAtPlayhead,
  copySelection,
  cutSelection,
  deleteToPlayhead,
  pasteClipboard,
  rippleDeleteSelection,
} from '../state/timelineActions';
import { TopBar } from './TopBar';
import { AssetPanel } from './AssetPanel';
import { Player } from './Player';
import { Inspector } from './Inspector';
import { Timeline } from './Timeline';
import { ExportDialog } from './ExportDialog';
import { CropHost } from './CropDialog';
import { currentDrag } from './dnd';

const TL_KEY = 'clipora.timelineHeight';

function isTyping(t: EventTarget | null): boolean {
  const el = t as HTMLElement | null;
  if (!el?.closest) return false;
  if (el.closest('textarea,select,[contenteditable="true"]')) return true;
  const inp = el.closest('input') as HTMLInputElement | null;
  return !!inp && !['range', 'checkbox', 'radio', 'button', 'color'].includes(inp.type);
}

/** Every clip edge, for jumping the playhead with the up and down arrows. */
function edges(): number[] {
  const p = editor.get().project;
  const set = new Set<number>([0]);
  for (const c of p.clips) {
    set.add(+c.start.toFixed(4));
    set.add(+clipEnd(c).toFixed(4));
  }
  for (const m of p.markers ?? []) set.add(+m.t.toFixed(4));
  return [...set].sort((a, b) => a - b);
}

export function Editor() {
  const [exporting, setExporting] = useState(false);
  const [dropping, setDropping] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [tlH, setTlH] = useState(() => {
    const v = Number(localStorage.getItem(TL_KEY));
    return v >= 160 ? v : 300;
  });

  // Keyboard shortcuts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (exporting || document.querySelector('.modal-back')) return;
      if (isTyping(e.target)) return;
      const mod = e.ctrlKey || e.metaKey;
      const k = e.key.toLowerCase();
      const fps = editor.get().project.fps;
      const step = (d: number) => {
        player.pause();
        player.seek(Math.max(0, Math.min(projectDuration(editor.get().project), getPlayhead() + d)));
      };
      let handled = true;
      if (k === ' ' && !mod) {
        // A focused button would also get the Space press; leave form controls alone.
        player.toggle();
      } else if (mod && k === 'z' && !e.shiftKey) undo();
      else if (mod && ((k === 'z' && e.shiftKey) || k === 'y')) redo();
      else if (mod && k === 'b') splitAtPlayhead();
      else if (mod && k === 'd') duplicateSelection();
      else if (mod && k === 'a') selectAll();
      else if (mod && k === 'c') copySelection();
      else if (mod && k === 'x') cutSelection();
      else if (mod && k === 'v') pasteClipboard();
      else if (!mod && k === 'q') deleteToPlayhead('left');
      else if (!mod && k === 'w') deleteToPlayhead('right');
      else if (!mod && e.shiftKey && (k === 'delete' || k === 'backspace')) rippleDeleteSelection();
      else if (mod && k === 's') {
        void saveNow().then(() => toast('Saved in this browser'));
      } else if (!mod && (k === 'delete' || k === 'backspace')) deleteSelection();
      else if (k === 'arrowleft') step(e.shiftKey ? -1 : -1 / fps);
      else if (k === 'arrowright') step(e.shiftKey ? 1 : 1 / fps);
      else if (k === 'arrowup' || k === 'arrowdown') {
        const t = getPlayhead();
        const all = edges();
        const next = k === 'arrowdown' ? all.find((x) => x > t + 1e-3) : [...all].reverse().find((x) => x < t - 1e-3);
        if (next !== undefined) {
          player.pause();
          player.seek(next);
        }
      } else if (k === 'home') step(-1e9);
      else if (k === 'end') step(1e9);
      else if (k === 'escape') select([]);
      else if (mod && k === 'e') setExporting(true);
      else if (!mod && k === 'm') {
        // M marks a beat on a selected clip with sound, and otherwise drops a marker on the timeline.
        const sel = editor.get().selection;
        if (sel.length === 1 && soundClipAt(editor.get().project, getPlayhead())) toggleBeatAtPlayhead();
        else addMarkerAtPlayhead();
      }
      else handled = false;
      if (handled) e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exporting]);

  // Files dropped anywhere outside the timeline go into the media library and onto the timeline at the playhead.
  useEffect(() => {
    let depth = 0;
    const hasFiles = (e: DragEvent) => !currentDrag() && !!e.dataTransfer?.types.includes('Files');
    const enter = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth++;
      setDropping(true);
    };
    const leave = (e: DragEvent) => {
      if (!hasFiles(e)) return;
      depth = Math.max(0, depth - 1);
      if (!depth) setDropping(false);
    };
    const over = (e: DragEvent) => {
      if (hasFiles(e)) e.preventDefault();
    };
    const drop = (e: DragEvent) => {
      depth = 0;
      setDropping(false);
      if (!hasFiles(e)) return;
      e.preventDefault();
      if ((e.target as HTMLElement)?.closest?.('.tl-scroll')) return; // the timeline places drops itself
      void importFiles([...(e.dataTransfer?.files ?? [])], { addToTimeline: true });
    };
    window.addEventListener('dragenter', enter);
    window.addEventListener('dragleave', leave);
    window.addEventListener('dragover', over);
    window.addEventListener('drop', drop);
    return () => {
      window.removeEventListener('dragenter', enter);
      window.removeEventListener('dragleave', leave);
      window.removeEventListener('dragover', over);
      window.removeEventListener('drop', drop);
    };
  }, []);

  const startResize = (e: React.PointerEvent) => {
    e.preventDefault();
    const y0 = e.clientY;
    const h0 = tlH;
    const max = () => (rootRef.current?.clientHeight ?? 800) - 44 - 260 - 20;
    let last = h0;
    const move = (ev: PointerEvent) => {
      last = Math.round(Math.max(160, Math.min(max(), h0 - (ev.clientY - y0))));
      setTlH(last);
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      try {
        localStorage.setItem(TL_KEY, String(last));
      } catch {
        /* storage blocked */
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };

  return (
    <div className="editor" ref={rootRef}>
      <TopBar onExport={() => setExporting(true)} />
      <div className="workspace" style={{ ['--tl-h' as string]: tlH + 'px' }}>
        <div className="upper">
          <AssetPanel />
          <Player />
          <Inspector />
        </div>
        <div
          className="splitter"
          role="separator"
          aria-orientation="horizontal"
          aria-label="Resize the timeline"
          onPointerDown={startResize}
          onDoubleClick={() => setTlH(300)}
        />
        <Timeline />
      </div>
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
      <CropHost />
      {dropping && <div className="drop-overlay">Drop to add to your project</div>}
    </div>
  );
}
