import { useState } from 'react';
import { DUB_LANGUAGES, DUB_M2M_LANGS, DUB_S3_LANGS, TTS_VOICES, dubClips, dubLanguageName, type Clip, type DubOriginal } from '@clipora/core';
import { useEditor } from '../state/editor';
import { CAPTION_LANGUAGES } from '../state/speechActions';
import { dubClip, dubByListening, stopDub, undub, useDubJob, type DubOptions } from '../state/dubActions';
import { Switch } from './MotionPanel';

/** Remembered between clips. */
let last: DubOptions = { lang: 'auto', voice: 'F1', original: 'lower', captions: true, to: 'en' };

const ORIGINALS: { id: DubOriginal; label: string; hint: string }[] = [
  { id: 'lower', label: 'Lower', hint: 'Keep the original quietly under the dub' },
  { id: 'mute', label: 'Mute', hint: 'Only the dub is heard' },
  { id: 'keep', label: 'Keep', hint: 'Leave the original as loud as it is' },
];

/**
 * The Audio tab's Dub part: the clip's speech is heard, put into English, Spanish, French or Portuguese and spoken
 * again by a voice, each line where it was said.
 */
export function DubSection({ c }: { c: Clip }) {
  const dubbed = c.dub;
  const lines = useEditor((s) => dubClips(s.project, c.id).length);
  const job = useDubJob((s) => s);
  const [o, setO] = useState<DubOptions>(() => (dubbed ? { lang: dubbed.lang, voice: dubbed.voice, original: dubbed.original, captions: !!dubbed.captions, to: dubbed.to ?? 'en' } : last));
  const change = (patch: Partial<DubOptions>) => {
    const next = { ...o, ...patch };
    setO(next);
    last = next;
  };
  const working = job.phase === 'working';
  const mine = working && job.clip === c.id;
  const pct = Math.round(job.progress * 100);
  const voice = TTS_VOICES.find((v) => v.id === (dubbed?.voice ?? o.voice))?.name ?? '';
  const to = o.to ?? 'en';
  const toName = dubLanguageName(to);
  const same = o.lang === to;
  return (
    <div className="insp-section dub" data-testid="dub">
      <h4 className="toggle-head">
        <span className="h4-title">Dub</span>
        {dubbed && <span className="anim-dot" aria-label="set" />}
      </h4>
      <p className="kf-hint">The speech is heard, put into another language and spoken again by a voice, each line where it was said.</p>
      <label className="field">
        <span>Into</span>
        <select aria-label="Language to dub into" value={to} onChange={(e) => change({ to: e.target.value })} disabled={working}>
          {DUB_LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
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
      {same && (
        <p className="kf-hint" data-testid="dub-same">
          {to === 'en' ? 'It is already English: the lines are spoken again in the voice you pick.' : `The clip is already in ${toName}. Pick another language to dub into.`}
        </p>
      )}
      {!same && o.lang !== 'en' && o.lang !== 'auto' && dubByListening(o.lang, to) && (
        <p className="kf-hint">The speech model puts this language into English itself{to === 'en' ? '' : `, then it is put into ${toName}`}.</p>
      )}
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
        <span>{toName} captions</span>
        <Switch on={o.captions} label={`${toName} captions`} onClick={() => change({ captions: !o.captions })} disabled={working} />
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
              Dubbed into {dubLanguageName(dubbed.to)} in {voice}&apos;s voice: {lines} {lines === 1 ? 'line' : 'lines'} on their own audio track.
            </p>
          )}
          <div className="velocity-actions">
            <button className="btn primary" data-testid="dub-go" disabled={working || (same && to !== 'en')} onClick={() => void dubClip(c.id, o)}>
              {dubbed ? 'Dub again' : `Dub into ${toName}`}
            </button>
            {dubbed && (
              <button className="btn" data-testid="dub-remove" onClick={() => undub(c.id)}>
                Remove dub
              </button>
            )}
          </div>
          <p className="kf-hint">
            The speech, translation and voice models download the first time, then work on this device.
            {DUB_M2M_LANGS.includes(to) ? (
              <span data-testid="dub-big"> {toName} needs a translation model of about 630 MB and a voice of about 400 MB, downloaded the first time.</span>
            ) : (
              DUB_S3_LANGS.includes(to) && <span data-testid="dub-big"> The voice for {toName} and the other new languages is about 400 MB.</span>
            )}
          </p>
        </>
      )}
    </div>
  );
}
