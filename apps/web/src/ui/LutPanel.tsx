import { useRef, useState } from 'react';
import { setClipLut, type Clip } from '@clipora/core';
import { useEditor } from '../state/editor';
import { deleteLut, importLut, pickLut } from '../state/gradeActions';
import { SliderField } from './controls';
import { withClip } from './kf';

/**
 * The Adjust tab's LUT section: import a .cube file, pick any LUT already in the project and set how strongly it
 * shows. Tables live in the project once, so the same LUT can go on many clips.
 */
export function LutSection({ c }: { c: Clip }) {
  const luts = useEditor((s) => s.project.luts) ?? [];
  const file = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const cur = c.lut ? luts.find((l) => l.id === c.lut!.id) : undefined;
  const onFile = async (f: File | undefined) => {
    if (!f) return;
    setBusy(true);
    try {
      await importLut(c.id, f);
    } finally {
      setBusy(false);
      if (file.current) file.current.value = '';
    }
  };
  return (
    <div className="insp-section grade-section lut-section" data-testid="lut-section">
      <h4>LUT</h4>
      <div className="field">
        <span>Name</span>
        <select aria-label="LUT" value={cur?.id ?? ''} onChange={(e) => pickLut(c.id, e.target.value || null)}>
          <option value="">None</option>
          {luts.map((l) => (
            <option key={l.id} value={l.id}>
              {l.name}
            </option>
          ))}
        </select>
      </div>
      {cur && (
        <SliderField
          label="Intensity"
          ariaLabel="LUT intensity"
          value={c.lut!.intensity}
          min={0}
          max={1}
          step={0.01}
          toDisplay={(v) => v * 100}
          fromDisplay={(v) => v / 100}
          suffix="%"
          apply={(d, v) => withClip(c.id, (cc) => setClipLut(cc, cc.lut?.id ?? null, v))(d)}
        />
      )}
      <input
        ref={file}
        type="file"
        accept=".cube"
        hidden
        data-testid="lut-file"
        onChange={(e) => void onFile(e.target.files?.[0])}
      />
      <p className="kf-hint">{cur ? `${cur.size}-step table.` : 'Import a 3D .cube LUT from a camera maker or another editor.'}</p>
      <div className="tr-actions">
        <button className="btn" disabled={busy} onClick={() => file.current?.click()}>
          {busy ? 'Reading…' : 'Import LUT'}
        </button>
        {cur && (
          <button className="btn" onClick={() => pickLut(c.id, null)}>
            Remove
          </button>
        )}
        {cur && (
          <button className="btn" onClick={() => deleteLut(cur.id)} title="Takes this LUT out of the project and off every clip">
            Delete from project
          </button>
        )}
      </div>
    </div>
  );
}
