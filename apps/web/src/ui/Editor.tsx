import { player } from '../engine/player';
import { useEffect, useRef, useState } from 'react';
import { importFiles } from '../state/actions';
import { closeAllCompounds } from '../state/editor';
import { findShortcut, sheetStore, useSheetOpen } from './shortcuts';
import { ShortcutSheet } from './ShortcutSheet';
import { SettingsDialog } from './SettingsDialog';
import { RecordWindow } from './RecordPanel';
import { LyricsTapper } from './LyricsTapper';
import { TopBar } from './TopBar';
import { AssetPanel, TABS } from './AssetPanel';
import { Player } from './Player';
import { Inspector } from './Inspector';
import { Timeline } from './Timeline';
import { ExportDialog } from './ExportDialog';
import { CropHost } from './CropDialog';
import { CoverHost } from './CoverDialog';
import { ReplaceHost } from './ReplaceDialog';
import { currentDrag } from './dnd';
import { useScreenLayout } from '../state/screen';
import { editor, useEditor, type AssetTab } from '../state/editor';
import { IconAdjust, IconClose } from './icons';


const TL_KEY = 'clipora.timelineHeight';

const SLIDER_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Home', 'End', 'PageUp', 'PageDown']);

function isTyping(t: EventTarget | null, key = ''): boolean {
  const el = t as HTMLElement | null;
  if (!el?.closest) return false;
  if (el.closest('textarea,select,[contenteditable="true"]')) return true;
  const inp = el.closest('input') as HTMLInputElement | null;
  if (!inp) return false;
  // A focused slider keeps its own arrow keys; they don't move the playhead.
  if (inp.type === 'range') return SLIDER_KEYS.has(key) && !inp.disabled;
  return !['checkbox', 'radio', 'button', 'color'].includes(inp.type);
}

type PhonePanel = 'edit' | AssetTab;

/**
 * Phone layout's tool row: Edit opens the selected clip's properties (or the project's), the rest open that asset
 * tab. Each opens as a panel that slides up over the timeline; tapping the open one again closes it.
 */
function PhoneTools({ open, onPick }: { open: PhonePanel | null; onPick: (p: PhonePanel) => void }) {
  const picked = useEditor((s) => s.selection.length > 0 || !!s.transitionSel);
  return (
    <nav className="phone-tools" aria-label="Tools">
      <button className={'phone-tool' + (open === 'edit' ? ' on' : '') + (picked ? ' hot' : '')} aria-pressed={open === 'edit'} onClick={() => onPick('edit')}>
        <IconAdjust size={20} />
        <span>Edit</span>
      </button>
      {TABS.map((t) => {
        const Icon = t.icon;
        return (
          <button key={t.id} className={'phone-tool' + (open === t.id ? ' on' : '')} aria-pressed={open === t.id} onClick={() => onPick(t.id)}>
            <Icon size={20} />
            <span>{t.label}</span>
          </button>
        );
      })}
    </nav>
  );
}

function PhoneSheet({ panel, onClose }: { panel: PhonePanel; onClose: () => void }) {
  const title = panel === 'edit' ? 'Edit' : TABS.find((t) => t.id === panel)!.label;
  return (
    <div className={'phone-sheet' + (panel === 'edit' ? ' edit' : '')} role="dialog" aria-label={title} data-testid="phone-sheet">
      <div className="phone-sheet-head">
        <span className="phone-sheet-grip" aria-hidden />
        <b>{title}</b>
        <button className="icon-btn" aria-label={'Close ' + title} onClick={onClose}>
          <IconClose size={18} />
        </button>
      </div>
      <div className="phone-sheet-body">{panel === 'edit' ? <Inspector /> : <AssetPanel />}</div>
    </div>
  );
}

export function Editor() {
  const layout = useScreenLayout();
  const phone = layout !== 'computer';
  const [panel, setPanel] = useState<PhonePanel | null>(null);
  const pickPanel = (p: PhonePanel) => {
    if (p !== 'edit') editor.set({ assetTab: p });
    setPanel((cur) => (cur === p ? null : p));
  };
  // A clip picked while the properties are open shows its own properties there; closing the sheet on Escape.
  useEffect(() => {
    if (!phone || !panel) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !document.querySelector('.modal-back') && setPanel(null);
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [phone, panel]);
  // The first click or key in the editor opens the sound card, so the first Play starts at once (Firefox takes
  // about a third of a second to open one).
  useEffect(() => {
    const warm = () => {
      player.warmAudio();
      off();
    };
    const off = () => {
      window.removeEventListener('pointerdown', warm, true);
      window.removeEventListener('keydown', warm, true);
    };
    window.addEventListener('pointerdown', warm, true);
    window.addEventListener('keydown', warm, true);
    return off;
  }, []);
  const [exporting, setExporting] = useState(false);
  // Export always makes the whole video, so an open compound clip is closed first.
  const startExport = () => {
    closeAllCompounds();
    setExporting(true);
  };
  const sheet = useSheetOpen();
  const setSheet = (open: boolean) => sheetStore.set({ open });
  const [dropping, setDropping] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const [tlH, setTlH] = useState(() => {
    const v = Number(localStorage.getItem(TL_KEY));
    return v >= 160 ? v : 300;
  });

  // Keyboard shortcuts: one map, in shortcuts.ts.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (exporting || sheet || document.querySelector('.modal-back')) return;
      if (isTyping(e.target, e.key)) return;
      const sc = findShortcut(e);
      if (!sc) return;
      if (sc.id === 'export') startExport();
      else if (sc.id === 'sheet') setSheet(true);
      else if (sc.run?.(e) === false) return;
      e.preventDefault();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [exporting, sheet]);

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
    <div className={'editor' + (phone ? ' phone ' + layout : '')} ref={rootRef} data-layout={layout}>
      <TopBar onExport={startExport} onShortcuts={() => setSheet(true)} />
      {phone ? (
        <div className="phone-work">
          <Player />
          <Timeline />
          {panel && <PhoneSheet panel={panel} onClose={() => setPanel(null)} />}
          <PhoneTools open={panel} onPick={pickPanel} />
        </div>
      ) : (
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
      )}
      {exporting && <ExportDialog onClose={() => setExporting(false)} />}
      <CropHost />
      <CoverHost />
      <ReplaceHost />
      {sheet && <ShortcutSheet onClose={() => setSheet(false)} />}
      <SettingsDialog />
      <RecordWindow />
      <LyricsTapper />
      {dropping && <div className="drop-overlay">Drop to add to your project</div>}
    </div>
  );
}
