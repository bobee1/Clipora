import { useEffect, useRef, useState } from 'react';
import { MARKER_COLORS, moveMarker, snap, snapPoints, timecode, type Marker, type Project } from '@clipora/core';
import { beginGesture, editor, endGesture, gestureUpdate, getPlayhead } from '../state/editor';
import { deleteMarker, selectMarker, updateMarker } from '../state/timelineActions';
import { player } from '../engine/player';

/** Flags on the ruler: click to jump there, drag to move, double-click to name or colour one. */
export function Markers({
  project,
  zoom,
  selected,
  timeAtClientX,
  lineHeight,
}: {
  project: Project;
  zoom: number;
  selected: string | null;
  timeAtClientX: (x: number) => number;
  lineHeight: number;
}) {
  const [editing, setEditing] = useState<string | null>(null);
  useEffect(() => {
    if (selected !== editing) setEditing(null);
  }, [selected, editing]);
  const markers = project.markers ?? [];
  const onDown = (e: React.PointerEvent, m: Marker) => {
    if (e.button !== 0) return;
    e.stopPropagation();
    e.preventDefault();
    selectMarker(m.id);
    const x0 = e.clientX;
    let moved = false;
    const move = (ev: PointerEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      if (!moved) {
        moved = true;
        beginGesture();
      }
      let t = timeAtClientX(ev.clientX);
      if (editor.get().snapping && !ev.altKey) {
        const pts = snapPoints(editor.get().project, [], getPlayhead()).filter((x) => Math.abs(x - m.t) > 1e-9);
        t = snap(t, pts, 8 / editor.get().zoom).t;
      }
      gestureUpdate((d) => moveMarker(d, m.id, t));
    };
    const up = () => {
      window.removeEventListener('pointermove', move);
      window.removeEventListener('pointerup', up);
      if (moved) endGesture();
      else {
        player.pause();
        player.seek(m.t);
      }
    };
    window.addEventListener('pointermove', move);
    window.addEventListener('pointerup', up);
  };
  return (
    <div className="marker-layer">
      {markers.map((m) => (
        <div key={m.id} className={'marker' + (selected === m.id ? ' on' : '')} style={{ left: m.t * zoom, ['--mk' as string]: m.color }}>
          <span className="marker-line" style={{ height: lineHeight }} aria-hidden="true" />
          <button
            type="button"
            className="marker-flag"
            data-marker={m.id}
            aria-label={`Marker at ${timecode(m.t, project.fps)}${m.label ? ': ' + m.label : ''}`}
            aria-pressed={selected === m.id}
            title={(m.label ? m.label + ' · ' : '') + 'Double-click to edit'}
            onPointerDown={(e) => onDown(e, m)}
            onDoubleClick={() => setEditing(m.id)}
          />
          {editing === m.id && <MarkerEditor marker={m} onClose={() => setEditing(null)} />}
        </div>
      ))}
    </div>
  );
}

function MarkerEditor({ marker, onClose }: { marker: Marker; onClose: () => void }) {
  const [label, setLabel] = useState(marker.label ?? '');
  const ref = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  useEffect(() => {
    inputRef.current?.focus();
    const away = (e: PointerEvent) => {
      if (!ref.current?.contains(e.target as Node)) onClose();
    };
    window.addEventListener('pointerdown', away, true);
    return () => window.removeEventListener('pointerdown', away, true);
  }, [onClose]);
  const save = () => {
    if ((marker.label ?? '') !== label) updateMarker(marker.id, { label });
  };
  return (
    <div className="marker-editor" ref={ref} role="dialog" aria-label="Edit marker" onPointerDown={(e) => e.stopPropagation()}>
      <input
        ref={inputRef}
        className="input"
        aria-label="Marker note"
        placeholder="Add a note"
        value={label}
        maxLength={80}
        onChange={(e) => setLabel(e.target.value)}
        onBlur={save}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Enter') {
            save();
            onClose();
          } else if (e.key === 'Escape') onClose();
        }}
      />
      <div className="marker-colors" role="radiogroup" aria-label="Marker colour">
        {MARKER_COLORS.map((c) => (
          <button
            key={c}
            type="button"
            role="radio"
            aria-checked={marker.color === c}
            aria-label={`Colour ${c}`}
            className={'marker-swatch' + (marker.color === c ? ' on' : '')}
            style={{ background: c }}
            onClick={() => updateMarker(marker.id, { color: c })}
          />
        ))}
      </div>
      <button
        type="button"
        className="btn danger small"
        onClick={() => {
          deleteMarker(marker.id);
          onClose();
        }}
      >
        Delete marker
      </button>
    </div>
  );
}
