import { useState } from 'react';
import { TTS_VOICES, dubClips, type Clip, type DubOriginal } from '@clipora/core';
import { useEditor } from '../state/editor';
import { CAPTION_LANGUAGES } from '../state/speechActions';
import { dubClip, dubByListening, stopDub, undub, useDubJob, type DubOptions } from '../state/dubActions';
import { Switch } from './MotionPanel';

/** Remembered between clips. */
let last: DubOptions = { lang: 'auto', voice: 'F1', original: 'lower', captions: true };

const ORIGINALS: { id: DubOriginal; label: string; hint: string }[] = [
  { id: 'lower', label: 'Lower', hint: 'Keep the original quietly under the English' },
  { id: 'mute', label: 'Mute', hint: 'Only the English is heard' },
  { id: 'keep', label: 'Keep', hint: 'Leave the original as loud as it is' },
];

/**
 * The Audio tab's Dub into English part: the clip's speech is heard, put into English and spoken again by a voice,
 * each line where it was said.
 */
export function DubSection({ c }: { c: Clip }) {
  const dubbed = c.dub;
  const lines = useEditor((s) => dubClips(s.project, c.id).length);
  const job = useDubJob((s) => s);
  const [o, setO] = useState<DubOptions>(() => (dubbed ? { lang: dubbed.lang, voice: dubbed.voice, original: dubbed.original, captions: !!dubbed.captions } : last));
  const change = (patch: Partial<DubOptions>) => {
    const next = { ...o, ...patch };
    setO(next);
    last = next;
  };
  const working = job.phase === 'working';
  const mine = working && job.clip === c.id;
  const pct = Math.round(job.progress * 100);
  const voice = TTS_VOICES.find((v) => v.id === (dubbed?.voice ?? o.voice))?.name ?? '';
  return (
    <div className="insp-section dub" data-testid="dub">
      <h4 className="toggle-head">
        <span className="h4-title">Dub into English</span>
        {dubbed && <span className="anim-dot" aria-label="set" />}
      </h4>
      <p className="kf-hint">The speech is heard, put into English and spoken again by a voice, each line where it was said.</p>
      <label className="field">
        <span>Spoken in</span>
        <select aria-label="Language spoken in the clip" value={o.lang} onChange={(e) => change({ lang: e.target.value })} disabled={working}>
          {CAPTION_LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      {o.lang === 'en' && <p className="kf-hint">It is already English: the lines are spoken again in the voice you pick.</p>}
      {o.lang !== 'en' && o.lang !== 'auto' && dubByListening(o.lang) && <p className="kf-hint">The speech model puts this language into English itself.</p>}
      <label className="field">
        <span>Voice</span>
        <select aria-label="Dub voice" value={o.voice} onChange={(e) => change({ voice: e.target.value })} disabled={working}>
          {TTS_VOICES.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}: {v.tone}
            </option>
          ))}
        </select>
      </label>
      <div className="field">
        <span>Original</span>
        <div className="seg" role="group" aria-label="Original speech">
          {ORIGINALS.map((x) => (
            <button key={x.id} type="button" title={x.hint} className={o.original === x.id ? 'on' : ''} aria-pressed={o.original === x.id} onClick={() => change({ original: x.id })} disabled={working}>
              {x.label}
            </button>
          ))}
        </div>
      </div>
      <div className="field switch-field">
        <span>English captions</span>
        <Switch on={o.captions} label="English captions" onClick={() => change({ captions: !o.captions })} disabled={working} />
      </div>
      {mine ? (
        <div className="job-progress" data-testid="dub-progress">
          <div className="job-bar">
            <span style={{ width: `${Math.max(2, pct)}%` }} />
          </div>
          <div className="job-row">
            <span>
              {job.label} {pct}%
            </span>
            <button className="btn ghost small" onClick={stopDub}>
              Stop
            </button>
          </div>
        </div>
      ) : (
        <>
          {dubbed && (
            <p className="kf-hint" data-testid="dub-info">
              Dubbed in {voice}&apos;s voice: {lines} {lines === 1 ? 'line' : 'lines'} on their own audio track.
            </p>
          )}
          <div className="velocity-actions">
            <button className="btn primary" data-testid="dub-go" disabled={working} onClick={() => void dubClip(c.id, o)}>
              {dubbed ? 'Dub again' : 'Dub into English'}
            </button>
            {dubbed && (
              <button className="btn" data-testid="dub-remove" onClick={() => undub(c.id)}>
                Remove dub
              </button>
            )}
          </div>
          <p className="kf-hint">The speech, translation and voice models download the first time, then work on this device.</p>
        </>
      )}
    </div>
  );
}
