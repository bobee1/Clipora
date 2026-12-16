import { useEffect, useState } from 'react';
import { innerLength, shortDuration, type Clip } from '@clipora/core';
import { breakApartCompound, editCompound, renameCompound } from '../state/compoundActions';
import { closeCompoundsTo, useEditor } from '../state/editor';
import { withKeys } from './shortcuts';
import { IconBack, IconCompound, IconUncompound } from './icons';

/** The Compound tab: its name, what is inside, and ways to open it or break it apart. */
export function CompoundSection({ c }: { c: Clip }) {
  const [name, setName] = useState(c.name);
  useEffect(() => setName(c.name), [c.name]);
  const inner = c.compound;
  const count = inner?.clips.length ?? 0;
  const tracks = inner ? inner.tracks.filter((t) => inner.clips.some((x) => x.trackId === t.id)).length : 0;
  const len = innerLength(c);
  const all = Math.abs(c.inPoint) < 1e-3 && Math.abs(c.duration - len) < 1e-3;
  return (
    <div className="insp-section" data-testid="compound-section">
      <h4>Compound clip</h4>
      <label className="field">
        <span>Name</span>
        <input
          type="text"
          aria-label="Compound clip name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          onBlur={() => name !== c.name && renameCompound(c.id, name)}
          onKeyDown={(e) => e.key === 'Enter' && (e.target as HTMLInputElement).blur()}
        />
      </label>
      <p className="kf-hint" data-testid="compound-info">
        {count} clip{count === 1 ? '' : 's'} on {tracks} track{tracks === 1 ? '' : 's'} inside, {shortDuration(len)} in all.
        {all ? ' It shows all of it.' : ` It shows ${shortDuration(c.duration)} of it.`}
      </p>
      <div className="btn-row">
        <button className="btn primary" onClick={() => editCompound(c.id)} data-testid="open-compound">
          <IconCompound size={14} /> Open to edit
        </button>
        <button className="btn" onClick={() => breakApartCompound(c.id)} data-testid="break-compound" title={withKeys('Put its clips back on the timeline', 'uncompound')}>
          <IconUncompound size={14} /> Break apart
        </button>
      </div>
      <p className="kf-hint">
        Its look, movement and sound settings work on everything inside together. Breaking it apart keeps the part it shows and lets go of those
        settings.
      </p>
    </div>
  );
}

/** Above the timeline while a compound clip is open: where you are, and the way back out. */
export function CompoundBar() {
  const path = useEditor((s) => s.compoundPath);
  if (!path.length) return null;
  return (
    <div className="cmp-bar" data-testid="compound-bar" role="navigation" aria-label="Compound clip being edited">
      <button className="btn small" onClick={() => closeCompoundsTo(path.length - 1)} aria-label="Close the compound clip" data-testid="compound-back">
        <IconBack size={14} /> Back
      </button>
      <ol className="cmp-crumbs">
        <li>
          <button className="link-btn" onClick={() => closeCompoundsTo(0)}>
            Project
          </button>
        </li>
        {path.map((x, i) => (
          <li key={x.id} aria-current={i === path.length - 1 ? 'location' : undefined}>
            {i === path.length - 1 ? <strong>{x.name}</strong> : <button className="link-btn" onClick={() => closeCompoundsTo(i + 1)}>{x.name}</button>}
          </li>
        ))}
      </ol>
      <span className="cmp-note">Editing what's inside. The preview shows only this compound clip.</span>
    </div>
  );
}
