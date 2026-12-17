import { useCallback, useState } from 'react';
import { clearArea, GRID_GUIDES, gridLines, safeZone, SAFE_ZONES, stillName, zoneFits, type GridGuide, type SafeZoneId } from '@clipora/core';
import { createStore, useStore } from '../state/createStore';
import { getPlayhead, rootProject, toast, useEditor } from '../state/editor';
import { player } from '../engine/player';
import { renderStill } from '../export/encode';
import { saveFile } from '../platform/downloads';
import { usePopup } from './controls';
import { IconCamera, IconGrid } from './icons';

/** Preview guides (a grid and a safe zone), kept for this browser. They never show in an export. */
export interface GuideState {
  grid: GridGuide;
  safe: SafeZoneId;
}

const PREF = 'clipora.guides';

function readPref(): GuideState {
  try {
    const v = JSON.parse(localStorage.getItem(PREF) ?? 'null') as Partial<GuideState> | null;
    return {
      grid: GRID_GUIDES.some((g) => g.id === v?.grid) ? v!.grid! : 'off',
      safe: v?.safe === 'off' || SAFE_ZONES.some((z) => z.id === v?.safe) ? (v?.safe ?? 'off') : 'off',
    };
  } catch {
    return { grid: 'off', safe: 'off' };
  }
}

export const guides = createStore<GuideState>(readPref());
const useGuides = <T,>(sel: (s: GuideState) => T) => useStore(guides, sel);

export function setGuides(patch: Partial<GuideState>): void {
  guides.set(patch);
  try {
    localStorage.setItem(PREF, JSON.stringify(guides.get()));
  } catch {
    /* private mode */
  }
}

/** Grid lines and the chosen app's covered parts, drawn over the preview. */
export function GuidesOverlay() {
  const grid = useGuides((s) => s.grid);
  const safe = useGuides((s) => s.safe);
  const z = safeZone(safe);
  const lines = gridLines(grid);
  if (!z && !lines.x.length) return null;
  const pct = (v: number) => `${(v * 100).toFixed(3)}%`;
  const clear = z ? clearArea(z) : null;
  return (
    <div className="pv-guides" data-testid="guides" aria-hidden>
      {lines.x.map((x) => (
        <i key={'x' + x} className="pv-line v" style={{ left: pct(x) }} />
      ))}
      {lines.y.map((y) => (
        <i key={'y' + y} className="pv-line h" style={{ top: pct(y) }} />
      ))}
      {z?.covered.map((r) => (
        <div key={r.label} className="pv-cover" data-testid="guide-cover" style={{ left: pct(r.x), top: pct(r.y), width: pct(r.w), height: pct(r.h) }}>
          <span>{r.label}</span>
        </div>
      ))}
      {z?.frames?.map((r) => (
        <div key={r.label} className="pv-frame" data-testid="guide-frame" style={{ left: pct(r.x), top: pct(r.y), width: pct(r.w), height: pct(r.h) }}>
          <span>{r.label}</span>
        </div>
      ))}
      {clear && !z?.frames && (
        <div className="pv-clear" data-testid="guide-clear" style={{ left: pct(clear.x), top: pct(clear.y), width: pct(clear.w), height: pct(clear.h) }} />
      )}
    </div>
  );
}

/** Player bar: a Guides menu with the grid and safe zones. */
export function GuidesMenu() {
  const grid = useGuides((s) => s.grid);
  const safe = useGuides((s) => s.safe);
  const { width, height } = useEditor((s) => s.project);
  const [open, setOpen] = useState(false);
  const close = useCallback(() => setOpen(false), []);
  const ref = usePopup(open, close);
  const z = safeZone(safe);
  const on = grid !== 'off' || safe !== 'off';
  return (
    <div style={{ position: 'relative' }}>
      <button
        className={'icon-btn' + (on ? ' on' : '')}
        aria-label="Guides"
        title="Guides: grid and safe zones"
        aria-haspopup="dialog"
        aria-expanded={open}
        onClick={() => setOpen((o) => !o)}
      >
        <IconGrid size={16} />
      </button>
      {open && (
        <div className="menu guides-menu" ref={ref} role="dialog" aria-label="Guides" data-testid="guides-menu">
          <div className="guides-label">Grid</div>
          <div className="seg" role="radiogroup" aria-label="Grid">
            {GRID_GUIDES.map((g) => (
              <button key={g.id} type="button" role="radio" aria-checked={grid === g.id} className={grid === g.id ? 'on' : ''} onClick={() => setGuides({ grid: g.id })}>
                {g.label}
              </button>
            ))}
          </div>
          <div className="guides-label">Safe zone</div>
          <div className="guides-zones" role="radiogroup" aria-label="Safe zone">
            {[{ id: 'off' as const, label: 'None' }, ...SAFE_ZONES].map((o) => (
              <button key={o.id} type="button" role="radio" aria-checked={safe === o.id} className={safe === o.id ? 'on' : ''} onClick={() => setGuides({ safe: o.id })}>
                {o.label}
              </button>
            ))}
          </div>
          {z && !zoneFits(z, width, height) && (
            <p className="guides-note" data-testid="guides-note">
              This zone is made for {z.aspect < 1 ? '9:16' : '16:9'} video; your project is a different shape.
            </p>
          )}
          {z && !z.frames && <p className="guides-note">Shaded parts are covered by the app's own buttons and text. Places are approximate.</p>}
          <p className="guides-note">Guides only show here; they are never in an export.</p>
        </div>
      )}
    </div>
  );
}

/** Saves the frame at the playhead as a PNG at the project's full size. */
export async function saveFrame(): Promise<string | null> {
  const p = rootProject();
  const t = getPlayhead();
  const name = stillName(p.name, t);
  try {
    const blob = await renderStill(p, t, p.width, p.height, 'image/png');
    const r = await saveFile(name, blob);
    if (r === 'saved' || r === 'downloaded') {
      toast(`Saved ${name}`);
      return name;
    }
    toast(r === 'declined' ? 'Saving was cancelled.' : r === 'busy' ? 'Another save is still open. Finish it, then try again.' : 'This page could not save the file.', 4000);
  } catch (e) {
    toast('Could not save the frame: ' + (e as Error).message, 5000);
  }
  return null;
}

export function SaveFrameButton() {
  const empty = useEditor((s) => s.project.clips.length === 0);
  const [busy, setBusy] = useState(false);
  return (
    <button
      className="icon-btn"
      aria-label="Save frame"
      title="Save this frame as a picture"
      disabled={empty || busy}
      onClick={async () => {
        player.pause();
        setBusy(true);
        await saveFrame();
        setBusy(false);
      }}
    >
      <IconCamera size={16} />
    </button>
  );
}
