import { DEFAULT_DUCK_DB, DUCK_MAX_DB, DUCK_MIN_DB, ENHANCE_DEFAULT, VOICES, beatTimes, clipEnd, duckTriggers, setDuck, setMuted, setVoice, voiceById, type Clip, type VoiceId } from '@clipora/core';
import { edit, useEditor } from '../state/editor';
import { isSpeechSource } from '../engine/ducking';
import { autoBeats, canSeparate, separateAudio, toggleBeatAtPlayhead } from '../state/audioActions';
import { player } from '../engine/player';
import { PlainSlider, SliderField } from './controls';
import { pausesOf, removeSilences, setSilenceOptions, silenceState, useSilences } from '../state/silenceActions';
import { KEEP_MAX, PAUSE_MAX, PAUSE_MIN } from '@clipora/core';
import { useEffect, useState } from 'react';
import { FIT_MIN, videoLengthFrom } from '@clipora/core';
import { fitBlock, fitSong, fitToVideo, songSpan } from '../state/musicFitActions';
import { getMedia } from '../media/library';
import { withClip } from './kf';
import { canIsolate, isolate, splitVoice, stopVocals, useVocalsJob } from '../state/vocalsActions';
import { IconBeat, IconSeparate } from './icons';
import { EqSection } from './EqPanel';

function Switch({ label, on, set, hideLabel }: { label: string; on: boolean; set: (on: boolean) => void; hideLabel?: boolean }) {
  return (
    <h4 className="toggle-head">
      <span className="h4-title">{hideLabel ? '' : label}</span>
      <button type="button" role="switch" aria-checked={on} aria-label={label} className={'switch' + (on ? ' on' : '')} onClick={() => set(!on)}>
        <span />
      </button>
    </h4>
  );
}

/** The clip's own sound on or off, and for video, moving the sound to its own track. */
export function SoundSwitch({ c }: { c: Clip }) {
  return (
    <>
      <Switch label="Sound" on={!c.muted} set={(on) => edit((d) => setMuted(d, c.id, !on))} />
      {c.kind === 'video' && (
        <button className="btn sound-sep" disabled={!canSeparate(c)} onClick={() => separateAudio(c.id)}>
          <IconSeparate size={16} /> Separate audio
        </button>
      )}
    </>
  );
}

/** Lines that suggest how each voice effect sounds, for its tile. */
const VOICE_PATHS: Record<VoiceId, string> = {
  chipmunk: 'M2 12 Q4 4 6 12 T10 12 T14 12 T18 12 T22 12',
  deep: 'M2 12 C6 2 10 2 12 12 S18 22 22 12',
  monster: 'M2 12 C5 1 8 22 11 6 S16 20 22 10',
  robot: 'M2 12 H5 V6 H9 V18 H13 V6 H17 V18 H20 V12 H22',
  echo: 'M2 12 Q4 5 6 12 Q8 19 10 12 M12 12 Q13.5 8 15 12 Q16.5 16 18 12 M19.5 12 Q20.3 10 21 12',
  hall: 'M3 19 V10 L12 4 L21 10 V19 M7 19 V12 M12 19 V12 M17 19 V12',
  megaphone: 'M3 10 V14 L12 19 V5 Z M15 9 L19 7 M15 12 H20 M15 15 L19 17',
  telephone: 'M5 4 Q3 4 3 7 Q4 15 12 20 Q15 21 17 19 L18 16 L14 14 L12 16 Q8 13 7 10 L9 8 L7 4 Z',
  radio: 'M4 9 H20 V19 H4 Z M7 9 L16 4 M14.5 14 m-2.5 0 a2.5 2.5 0 1 0 5 0 a2.5 2.5 0 1 0 -5 0 M6 12 H10 M6 15 H10',
  underwater: 'M2 9 Q5 6 8 9 T14 9 T20 9 M2 15 Q5 12 8 15 T14 15 T20 15',
  vibrato: 'M2 12 Q3.5 6 5 12 T8 12 T11 12 T14 12 T17 12 T20 12',
  tremolo: 'M3 12 H5 M7 8 V16 M10 5 V19 M13 8 V16 M16 5 V19 M19 9 V15',
};

/** Clean-up, voice effects and beat marks for a clip with sound. */
export function SoundTools({ c, t }: { c: Clip; t: number }) {
  const voice = c.voice;
  const beats = beatTimes(c);
  const inClip = t >= c.start && t <= clipEnd(c);
  const onBeat = beats.some((b) => Math.abs(b - t) < 0.05);
  const pct = { toDisplay: (v: number) => v * 100, fromDisplay: (v: number) => v / 100, suffix: '%' };
  return (
    <>
      <div className="insp-section" data-testid="enhance-voice">
        <Switch
          label="Enhance voice"
          on={!!c.enhance}
          set={(on) => edit(withClip(c.id, (cc) => (on ? (cc.enhance = ENHANCE_DEFAULT) : delete cc.enhance)))}
        />
        {c.enhance ? (
          <>
            <SliderField label="Enhance strength" value={c.enhance} min={0.05} max={1} step={0.05} {...pct} apply={(d, v) => withClip(c.id, (cc) => (cc.enhance = v))(d)} />
            <p className="kf-hint">Clearer, steadier speech: rumble and boxiness out, words brought forward, levels evened{c.denoise ? '' : ', background noise turned down'}{c.normalize ? '' : ' and loudness set'}.</p>
          </>
        ) : (
          <p className="kf-hint" style={{ marginBottom: 12 }}>Makes a voice recording sound clearer and more even in one step.</p>
        )}
      </div>
      <div className="insp-section">
        <Switch label="Normalize loudness" on={!!c.normalize} set={(on) => edit(withClip(c.id, (cc) => (on ? (cc.normalize = true) : delete cc.normalize)))} />
        <p className="kf-hint" style={{ marginBottom: 12 }}>Brings quiet or loud recordings to an even, standard level.</p>
        <Switch
          label="Reduce noise"
          on={!!c.denoise}
          set={(on) => edit(withClip(c.id, (cc) => (on ? (cc.denoise = 0.6) : delete cc.denoise)))}
        />
        {c.denoise ? (
          <SliderField label="Noise reduction" value={c.denoise} min={0.05} max={1} step={0.05} {...pct} apply={(d, v) => withClip(c.id, (cc) => (cc.denoise = v))(d)} />
        ) : (
          <p className="kf-hint">Turns down steady background sound such as hum, hiss, wind or a fan.</p>
        )}
      </div>
      <VocalsSection c={c} />
      <FitSection c={c} />
      <DuckSection c={c} />
      <SilenceSection key={'sil' + c.id} c={c} />
      <EqSection c={c} />
      <div className="insp-section">
        <h4>
          <span className="h4-title">Voice changer</span>
          {voice && (
            <button className="reset" onClick={() => edit((d) => void setVoice(d, c.id, null))}>
              Remove
            </button>
          )}
        </h4>
        <div className="voice-grid" role="listbox" aria-label="Voice effects">
          <button type="button" role="option" aria-selected={!voice} className={'voice-tile' + (!voice ? ' on' : '')} aria-label="Voice effect: None" onClick={() => edit((d) => void setVoice(d, c.id, null))}>
            <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
              <path d="M6 6 L18 18 M18 6 L6 18" />
            </svg>
            <span>None</span>
          </button>
          {VOICES.map((v) => (
            <button
              key={v.id}
              type="button"
              role="option"
              aria-selected={voice?.id === v.id}
              className={'voice-tile' + (voice?.id === v.id ? ' on' : '')}
              aria-label={`Voice effect: ${v.name}`}
              title={v.hint}
              onClick={() => {
                edit((d) => void setVoice(d, c.id, v.id));
                // Hear it straight away, from the playhead or the clip's start.
                const from = inClip ? t : c.start;
                player.playRange(from, Math.min(clipEnd(c), from + 3));
              }}
            >
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true">
                <path d={VOICE_PATHS[v.id]} />
              </svg>
              <span>{v.name}</span>
            </button>
          ))}
        </div>
        {voice && (
          <SliderField
            label="Effect strength"
            value={voice.amount}
            min={0}
            max={1}
            step={0.01}
            {...pct}
            apply={(d, v) => withClip(c.id, (cc) => cc.voice && (cc.voice.amount = v))(d)}
          />
        )}
        {voice && <p className="kf-hint">{voiceById(voice.id)?.hint}.</p>}
      </div>
      <div className="insp-section">
        <h4>
          <span className="h4-title">Beats</span>
          {!!beats.length && (
            <button className="reset" onClick={() => edit(withClip(c.id, (cc) => (delete cc.beats, delete cc.autoBeats)))}>
              Clear
            </button>
          )}
        </h4>
        <div className="seg beat-auto" role="radiogroup" aria-label="Find beats automatically">
          {([0, 1, 2] as const).map((lv) => (
            <button
              key={lv}
              type="button"
              role="radio"
              aria-checked={(c.autoBeats ?? 0) === lv}
              className={(c.autoBeats ?? 0) === lv ? 'on' : ''}
              onClick={() => autoBeats(c.id, lv)}
            >
              {lv === 0 ? 'Off' : lv === 1 ? 'Main beats' : 'All beats'}
            </button>
          ))}
        </div>
        <div className="beat-row">
          <span className="muted" data-testid="beat-count">
            {beats.length ? `${beats.length} beat ${beats.length === 1 ? 'mark' : 'marks'}` : 'No beat marks'}
          </span>
          <button className="btn small" disabled={!inClip} onClick={toggleBeatAtPlayhead}>
            <IconBeat size={14} /> {onBeat ? 'Remove beat' : 'Add beat'}
          </button>
        </div>
        <p className="kf-hint">Clips snap to beat marks when you drag or trim them. Press M to mark a beat at the playhead while the music plays.</p>
      </div>
    </>
  );
}

/** Auto ducking: the clip goes quieter while other clips speak, then comes back up. */
/** Remove silences: the pauses in this clip's own sound, marked on the timeline, cut out in one go. */
function SilenceSection({ c }: { c: Clip }) {
  const minPause = useSilences((s) => s.minPause);
  const keep = useSilences((s) => s.keep);
  useEditor((s) => s.project);
  useEffect(() => {
    silenceState.set({ showing: c.id });
    return () => {
      if (silenceState.get().showing === c.id) silenceState.set({ showing: null });
    };
  }, [c.id]);
  const hasSound = c.kind === 'audio' || !!getMedia(c.mediaId)?.asset.hasAudio;
  const pauses = hasSound && !c.muted ? pausesOf(c, { minPause, keep, showing: null }) : null;
  const total = pauses?.reduce((n, [s, e]) => n + (e - s), 0) ?? 0;
  const n = pauses?.length ?? 0;
  return (
    <div className="insp-section silence-section" data-testid="silence-section">
      <h4>Remove silences</h4>
      <PlainSlider label="Shortest pause" ariaLabel="Shortest pause" value={minPause} min={PAUSE_MIN} max={PAUSE_MAX} step={0.1} show={(v) => v.toFixed(1) + ' s'} set={(v) => setSilenceOptions({ minPause: v })} />
      <PlainSlider label="Keep around speech" ariaLabel="Keep around speech" value={keep} min={0} max={KEEP_MAX} step={0.05} show={(v) => v.toFixed(2) + ' s'} set={(v) => setSilenceOptions({ keep: v })} />
      <p className="kf-hint" data-testid="silence-hint">
        {pauses === null
          ? !hasSound
            ? 'This clip has no sound of its own to read.'
            : c.muted
              ? "This clip's sound is off or on its own track. Remove silences on the sound clip instead."
              : 'The sound is still loading.'
          : n
            ? `Found ${n} ${n === 1 ? 'pause' : 'pauses'}, ${total.toFixed(1)} s in all. They are marked on the clip in the timeline.`
            : 'No pauses this long were found in this clip.'}
      </p>
      <button type="button" className="btn primary silence-go" disabled={!n} onClick={() => removeSilences(c.id)}>
        {n ? `Remove ${n} ${n === 1 ? 'pause' : 'pauses'}` : 'Remove pauses'}
      </button>
    </div>
  );
}

function DuckSection({ c }: { c: Clip }) {
  const project = useEditor((s) => s.project);
  const n = c.duck ? duckTriggers(project, c, isSpeechSource).length : 0;
  return (
    <div className="insp-section duck-section" data-testid="duck-section">
      <Switch label="Auto ducking" on={!!c.duck} set={(on) => edit(withClip(c.id, (cc) => setDuck(cc, on ? DEFAULT_DUCK_DB : null)))} />
      {c.duck && (
        <SliderField
          label="Lower by"
          ariaLabel="Ducking amount"
          value={c.duck.db}
          min={DUCK_MIN_DB}
          max={DUCK_MAX_DB}
          step={1}
          suffix="dB"
          apply={(d, v) => withClip(c.id, (cc) => setDuck(cc, v))(d)}
        />
      )}
      <p className="kf-hint" data-testid="duck-hint">
        {!c.duck
          ? 'Turns this clip down while other clips speak, and back up when they stop. Good for music under talking.'
          : n
            ? `Listening to ${n} other ${n === 1 ? 'clip' : 'clips'} with sound under this one.`
            : 'No other clip with sound plays under this one yet, so nothing is turned down.'}
      </p>
    </div>
  );
}

/** Fit the song to the video's length, or to a length typed in. */
function FitSection({ c }: { c: Clip }) {
  const project = useEditor((s) => s.project);
  useEditor((s) => s.mediaVersion);
  const [len, setLen] = useState('');
  if (c.kind !== 'audio' || c.tts) return null;
  const video = videoLengthFrom(project, c.start);
  const span = songSpan(c);
  const why = fitBlock(c);
  const song = span ? span.end - span.start : 0;
  const typed = Number(len);
  return (
    <div className="insp-section fit-section" data-testid="fit-section">
      <h4>
        <span className="h4-title">Fit to length</span>
      </h4>
      <p className="kf-hint" data-testid="fit-hint">
        {why ?? `The song runs ${song.toFixed(1)} s from here. Fitting cuts or repeats whole bars in the middle, on the beat, so it keeps its start and its own ending.`}
      </p>
      <button className="btn primary fit-video" disabled={!!why || video < FIT_MIN} onClick={() => fitToVideo(c.id)}>
        Fit to the video ({video.toFixed(1)} s)
      </button>
      <div className="fit-own">
        <label>
          Length
          <input type="number" min={FIT_MIN} step={0.1} value={len} placeholder={song.toFixed(1)} aria-label="Length to fit to, in seconds" onChange={(e) => setLen(e.target.value)} />
          <span>s</span>
        </label>
        <button className="btn" disabled={!!why || !(typed >= FIT_MIN)} onClick={() => fitSong(c.id, typed)}>
          Fit
        </button>
      </div>
    </div>
  );
}

/** Vocal isolation: keep only the voice, take it out, or split voice and music onto their own tracks. */
function VocalsSection({ c }: { c: Clip }) {
  const job = useVocalsJob((s) => s);
  const busy = job.phase === 'working';
  const mine = busy && job.clipId === c.id;
  const ok = canIsolate(c);
  const keep = c.vocals?.keep;
  return (
    <div className="insp-section vocals-section" data-testid="vocals">
      <h4>
        <span className="h4-title">Vocal isolation</span>
        {keep && (
          <button className="reset" onClick={() => void isolate(c.id, null)}>
            Off
          </button>
        )}
      </h4>
      <div className="seg vocals-seg" role="radiogroup" aria-label="Vocal isolation">
        {(
          [
            ['', 'Whole sound'],
            ['voice', 'Keep voice'],
            ['music', 'Remove voice'],
          ] as const
        ).map(([k, label]) => (
          <button
            key={k || 'off'}
            type="button"
            role="radio"
            aria-checked={(keep ?? '') === k}
            className={(keep ?? '') === k ? 'on' : ''}
            disabled={!ok || busy}
            data-testid={'vocals-' + (k || 'off')}
            onClick={() => void isolate(c.id, k || null)}
          >
            {label}
          </button>
        ))}
      </div>
      <button type="button" className="btn vocals-split" data-testid="vocals-split" disabled={!ok || busy || !!c.muted} onClick={() => void splitVoice(c.id)}>
        Split voice and music
      </button>
      {mine ? (
        <div className="job-progress" data-testid="vocals-progress" role="status">
          <div className="job-bar">
            <span style={{ width: `${Math.round(job.progress * 100)}%` }} />
          </div>
          <div className="job-row">
            <span>{job.label}</span>
            <button className="btn small" onClick={stopVocals}>
              Stop
            </button>
          </div>
        </div>
      ) : (
        <p className="kf-hint">
          {ok
            ? 'Finds the singing or speech in this clip, so you can keep it alone, take it out for karaoke, or put each part on its own track.'
            : 'This clip has no sound to split.'}
        </p>
      )}
    </div>
  );
}
