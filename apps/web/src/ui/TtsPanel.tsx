import { useEffect } from 'react';
import { LEGAL } from './LegalLinks';
import { TTS_SPEED_MAX, TTS_SPEED_MIN, TTS_VOICES, clipSpeechText, hasWords, speakableTexts, speechFor, speechStale, ttsVoice, type Clip } from '@clipora/core';
import { editor, useEditor } from '../state/editor';
import { makeSpeech, previewVoice, setTtsPrefs, speechTargets, stopSpeech, stopVoicePreview, useTtsJob, useTtsPrefs } from '../state/ttsActions';

function VoiceCard({ id }: { id: string }) {
  const v = ttsVoice(id);
  const on = useTtsPrefs((s) => s.voice === id);
  const playing = useTtsJob((s) => s.playing === id);
  const sampling = useTtsJob((s) => s.sampling === id);
  return (
    <button
      type="button"
      className={'tts-voice' + (on ? ' on' : '') + (playing ? ' playing' : '')}
      data-voice={id}
      aria-pressed={on}
      aria-label={`${v.name}, ${v.gender} voice, ${v.tone}`}
      title="Pick this voice and hear a sample"
      onClick={() => {
        setTtsPrefs({ voice: id });
        void previewVoice(id);
      }}
    >
      <span className={'tts-face ' + v.gender} aria-hidden="true">
        {v.name[0]}
      </span>
      <b>{v.name}</b>
      <span className="tts-tone">{sampling ? 'Making sample…' : playing ? 'Playing…' : v.tone}</span>
    </button>
  );
}

/** Inspector tab for text: read the text aloud in one of the voices, onto an audio track under it. */
export function TtsSection({ c }: { c: Clip }) {
  const project = useEditor((s) => s.project);
  const { voice, speed, all, fit } = useTtsPrefs((s) => s);
  const job = useTtsJob((s) => s);
  useEffect(() => stopVoicePreview, []);
  const speech = speechFor(project, c.id);
  const stale = speech ? speechStale(project, speech) : false;
  const targets = speechTargets(project, c.id, all);
  const total = speakableTexts(project).length;
  const own = hasWords(clipSpeechText(c));
  const working = job.phase === 'working';
  const label = all ? `Read all ${targets.length} ${targets.length === 1 ? 'text' : 'texts'}` : speech ? 'Update speech' : 'Generate speech';

  return (
    <div className="insp-section tts-section" data-testid="tts-section">
      <h4>Voice</h4>
      <div className="tts-voices" role="group" aria-label="Voices">
        {TTS_VOICES.map((v) => (
          <VoiceCard key={v.id} id={v.id} />
        ))}
      </div>
      <div className="field">
        <span>Speed</span>
        <div className="slider-row">
          <input
            type="range"
            aria-label="Speech speed"
            min={TTS_SPEED_MIN}
            max={TTS_SPEED_MAX}
            step={0.05}
            value={speed}
            style={{ ['--fill' as string]: ((speed - TTS_SPEED_MIN) / (TTS_SPEED_MAX - TTS_SPEED_MIN)) * 100 + '%' }}
            onChange={(e) => setTtsPrefs({ speed: parseFloat(e.target.value) })}
          />
          <span className="tts-speed" data-testid="tts-speed">
            {speed.toFixed(2)}×
          </span>
        </div>
      </div>
      <label className="tts-check">
        <input type="checkbox" checked={all} onChange={(e) => setTtsPrefs({ all: e.target.checked })} />
        Apply to all text{total > 1 ? ` (${total})` : ''}
      </label>
      <label className="tts-check">
        <input type="checkbox" checked={fit} onChange={(e) => setTtsPrefs({ fit: e.target.checked })} />
        Make the text last as long as its speech
      </label>
      {working ? (
        <div className="job-progress" data-testid="tts-progress">
          <div className="job-bar">
            <span style={{ width: `${Math.max(2, Math.round(job.progress * 100))}%` }} />
          </div>
          <div className="job-row">
            <span>
              {job.label} {Math.round(job.progress * 100)}%
            </span>
            <button type="button" className="btn ghost small" onClick={stopSpeech}>
              Stop
            </button>
          </div>
        </div>
      ) : (
        <button type="button" className="btn primary tts-go" disabled={!targets.length || !!job.sampling} onClick={() => void makeSpeech(targets.map((t) => t.id))}>
          {label}
        </button>
      )}
      <p className="kf-hint" data-testid="tts-hint">
        {!own && !all
          ? 'This text has no words to read yet.'
          : speech && stale
            ? 'The words changed since this speech was made. Update it to read the new text.'
            : speech
              ? `Speech in ${ttsVoice(speech.tts!.voice).name}'s voice is on the timeline. Updating it replaces it in place.`
              : `Reads the text aloud in ${ttsVoice(voice).name}'s voice and puts the speech on an audio track under it.`}
      </p>
      <p className="kf-hint tts-note">The voices run in your browser. The voice model downloads once (about 260 MB) and is kept for next time.</p>
      <p className="kf-hint tts-note" data-testid="tts-terms">
        When you share speech made with these voices, say it is machine generated. The voice model's{' '}
        <a href={LEGAL.voices} target="_blank" rel="noopener">
          use rules
        </a>{' '}
        apply.
      </p>
    </div>
  );
}

/** On a speech clip's Audio tab: where it came from, with a way back to its text. */
export function SpeechSource({ c }: { c: Clip }) {
  const project = useEditor((s) => s.project);
  if (!c.tts) return null;
  const src = c.tts.from ? project.clips.find((x) => x.id === c.tts!.from) : undefined;
  const stale = speechStale(project, c);
  return (
    <div className="insp-section" data-testid="speech-source">
      <h4>Text to speech</h4>
      <p className="kf-hint">
        {ttsVoice(c.tts.voice).name}'s voice at {c.tts.speed.toFixed(2)}×: “{c.tts.text.length > 80 ? c.tts.text.slice(0, 80) + '…' : c.tts.text}”
        {stale ? ' The text has changed since.' : ''}
      </p>
      {src && (
        <button type="button" className="btn" onClick={() => editor.set({ selection: [src.id], inspectorTab: 'tts' })}>
          Change voice or words
        </button>
      )}
    </div>
  );
}
