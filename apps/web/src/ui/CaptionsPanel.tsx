import { useEffect, useMemo, useRef, useState } from 'react';
import { captionClips, shortDuration, type Clip } from '@clipora/core';
import { editor, getPlayhead, onPlayhead, useEditor } from '../state/editor';
import { player } from '../engine/player';
import {
  captionScope,
  deleteCaptionGroup,
  importCaptions,
  mergeWithNext,
  setCaptionText,
  shiftCaptions,
  splitCaption,
  styleCaptionGroup,
  styleGroupIn,
} from '../state/captionActions';
import { autoCaptions, CAPTION_LANGUAGES, CAPTION_SOURCES, stopCaptions, useCaptionJob, type CaptionSource } from '../state/speechActions';
import { pickFiles } from './AssetPanel';
import { ColorField } from './controls';
import { IconUpload } from './icons';
import { autoLyrics, setLyricsText, startTapping, useLyrics } from '../state/lyricsActions';
import { lyricLines } from '@clipora/core';

function Progress({ pct, label, onStop }: { pct: number; label: string; onStop: () => void }) {
  return (
    <div className="job-progress" data-testid="caption-progress">
      <div className="job-bar">
        <span style={{ width: `${Math.max(2, pct)}%` }} />
      </div>
      <div className="job-row">
        <span>
          {label} {pct}%
        </span>
        <button className="btn ghost small" onClick={onStop}>
          Stop
        </button>
      </div>
    </div>
  );
}

/** Text panel: auto captions from the project's speech, and captions from a subtitle file. */
export function CaptionsAsset() {
  const [source, setSource] = useState<CaptionSource>('video');
  const [lang, setLang] = useState('auto');
  const [replace, setReplace] = useState(true);
  const job = useCaptionJob((s) => s);
  const hasCaptions = useEditor((s) => s.project.clips.some((c) => c.caption));
  const working = job.phase !== 'idle';
  return (
    <div className="captions-asset">
      <div className="subhead">Auto captions</div>
      <p className="kf-hint" style={{ marginTop: 0 }}>
        Turns the speech in your project into timed captions, word by word. The speech model runs on this device.
      </p>
      <label className="field">
        <span>Speech from</span>
        <select className="input" aria-label="Caption source" value={source} onChange={(e) => setSource(e.target.value as CaptionSource)} disabled={working}>
          {CAPTION_SOURCES.map((s) => (
            <option key={s.id} value={s.id}>
              {s.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>Language</span>
        <select className="input" aria-label="Spoken language" value={lang} onChange={(e) => setLang(e.target.value)} disabled={working}>
          {CAPTION_LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      {hasCaptions && (
        <label className="check-row">
          <input type="checkbox" checked={replace} onChange={(e) => setReplace(e.target.checked)} disabled={working} /> Replace the current captions
        </label>
      )}
      {working ? (
        <Progress pct={Math.round(job.progress * 100)} label={job.label} onStop={stopCaptions} />
      ) : (
        <button className="btn primary" style={{ width: '100%', marginTop: 8 }} onClick={() => void autoCaptions({ source, language: lang, replace })}>
          Generate captions
        </button>
      )}
      <LyricsSection lang={lang} working={working} />
      <div className="subhead">Caption file</div>
      <button
        className="btn"
        style={{ width: '100%' }}
        onClick={() => pickFiles('.srt,.vtt,text/vtt,application/x-subrip', (fs) => fs[0] && void importCaptions(fs[0], replace))}
      >
        <IconUpload size={16} /> Import captions (.srt, .vtt)
      </button>
    </div>
  );
}

/** Inspector tab of a caption: every line of its group, to read, fix, split, join and re-time together. */
export function CaptionListSection({ c }: { c: Clip }) {
  const group = c.caption!.group;
  const project = useEditor((s) => s.project);
  const lines = useMemo(() => captionClips(project, group), [project, group]);
  const [scope, setScope] = useState(captionScope.all);
  const [now, setNow] = useState(getPlayhead());
  useEffect(() => onPlayhead(setNow), []);
  const listRef = useRef<HTMLDivElement>(null);
  const hasWords = lines.some((x) => x.caption?.words?.length);
  const hl = c.text?.highlight ?? null;
  const toggleScope = () => {
    captionScope.all = !captionScope.all;
    setScope(captionScope.all);
  };
  return (
    <>
      <div className="insp-section">
        <h4 className="toggle-head">
          <span className="h4-title">Apply style to all captions</span>
          <button type="button" role="switch" aria-checked={scope} aria-label="Apply style to all captions" className={'switch' + (scope ? ' on' : '')} onClick={toggleScope}>
            <span />
          </button>
        </h4>
        <p className="kf-hint">
          {scope ? 'Changes in the Text tab reach every caption in this set.' : 'Changes in the Text tab reach only the selected caption.'}
        </p>
        {hasWords && (
          <>
            <h4 className="toggle-head">
              <span className="h4-title">Highlight the spoken word</span>
              <button
                type="button"
                role="switch"
                aria-checked={!!hl}
                aria-label="Highlight the spoken word"
                className={'switch' + (hl ? ' on' : '')}
                onClick={() => styleCaptionGroup(c.id, { highlight: hl ? null : '#ffd84a' })}
              >
                <span />
              </button>
            </h4>
            {hl && <ColorField label="Highlight colour" value={hl} apply={(d, v) => styleGroupIn(d, c.id, { highlight: v })} />}
            {hl && (
              <h4 className="toggle-head">
                <span className="h4-title">Fill words as they're sung</span>
                <button
                  type="button"
                  role="switch"
                  aria-checked={!!c.text?.karaoke}
                  aria-label="Fill words as they're sung"
                  className={'switch' + (c.text?.karaoke ? ' on' : '')}
                  onClick={() => styleCaptionGroup(c.id, { karaoke: !c.text?.karaoke })}
                >
                  <span />
                </button>
              </h4>
            )}
          </>
        )}
      </div>
      <div className="insp-section">
        <h4>Timing</h4>
        <div className="tr-actions caption-shift" role="group" aria-label="Move all captions">
          <button className="btn small" onClick={() => shiftCaptions(group, -0.5)} title="Move every caption half a second earlier">
            −0.5 s
          </button>
          <button className="btn small" onClick={() => shiftCaptions(group, -0.1)} title="Move every caption a tenth of a second earlier">
            −0.1 s
          </button>
          <button className="btn small" onClick={() => shiftCaptions(group, 0.1)} title="Move every caption a tenth of a second later">
            +0.1 s
          </button>
          <button className="btn small" onClick={() => shiftCaptions(group, 0.5)} title="Move every caption half a second later">
            +0.5 s
          </button>
        </div>
      </div>
      <div className="insp-section">
        <h4>
          {lines.length} {lines.length === 1 ? 'caption' : 'captions'}
        </h4>
        <div className="caption-list" ref={listRef} role="list" aria-label="Captions">
          {lines.map((x, i) => (
            <CaptionRow key={x.id} c={x} last={i === lines.length - 1} selected={x.id === c.id} playing={now >= x.start && now < x.start + x.duration} />
          ))}
        </div>
        <div className="tr-actions" style={{ marginTop: 8 }}>
          <button className="btn danger small" onClick={() => deleteCaptionGroup(group)}>
            Delete all captions
          </button>
        </div>
      </div>
    </>
  );
}

function CaptionRow({ c, last, selected, playing }: { c: Clip; last: boolean; selected: boolean; playing: boolean }) {
  const [text, setText] = useState(c.text!.content);
  useEffect(() => setText(c.text!.content), [c.text]);
  const ref = useRef<HTMLTextAreaElement>(null);
  return (
    <div role="listitem" className={'caption-row' + (selected ? ' sel' : '') + (playing ? ' now' : '')}>
      <button
        className="caption-time"
        title="Go to this caption"
        onClick={() => {
          player.seek(c.start + 1e-3);
          editor.set({ selection: [c.id] });
        }}
      >
        {shortDuration(c.start)}
      </button>
      <textarea
        ref={ref}
        className="input"
        aria-label="Caption text"
        rows={1}
        value={text}
        onChange={(e) => setText(e.target.value)}
        onBlur={() => setCaptionText(c.id, text.trim() || c.text!.content)}
        onKeyDown={(e) => {
          if (e.key === 'Enter' && !e.shiftKey) {
            e.preventDefault();
            (e.target as HTMLTextAreaElement).blur();
          }
        }}
      />
      <div className="caption-tools">
        <button
          className="btn ghost small"
          title="Split this caption where the cursor is"
          aria-label="Split caption"
          onClick={() => {
            const at = ref.current?.selectionStart ?? Math.floor(text.length / 2);
            splitCaption(c.id, at > 0 && at < text.length ? at : Math.floor(text.length / 2));
          }}
        >
          Split
        </button>
        {!last && (
          <button className="btn ghost small" title="Join this caption with the next one" aria-label="Join with next" onClick={() => mergeWithNext(c.id)}>
            Join
          </button>
        )}
      </div>
    </div>
  );
}

/** Lyrics: paste a song's words and tap along to time them, or let the speech model hear them. */
function LyricsSection({ lang, working }: { lang: string; working: boolean }) {
  const text = useLyrics((s) => s.text);
  const n = lyricLines(text).length;
  return (
    <div className="lyrics-section" data-testid="lyrics">
      <div className="subhead">Lyrics</div>
      <p className="kf-hint" style={{ marginTop: 0 }}>
        Paste the words of the song, one sung line per line, then tap along as it plays to time each line. The words fill with colour as they're sung.
      </p>
      <textarea
        className="input"
        aria-label="Lyrics"
        rows={5}
        placeholder={'First line of the song\nSecond line…'}
        value={text}
        onChange={(e) => setLyricsText(e.target.value)}
      />
      <button className="btn primary" style={{ width: '100%' }} disabled={!n || working} onClick={() => startTapping()} data-testid="lyrics-tap">
        Tap along{n ? ` (${n} ${n === 1 ? 'line' : 'lines'})` : ''}
      </button>
      <button className="btn" style={{ width: '100%' }} disabled={working} onClick={() => void autoLyrics(lang)} title="The speech model listens to the songs on the audio tracks">
        Hear the lyrics from the song
      </button>
    </div>
  );
}

