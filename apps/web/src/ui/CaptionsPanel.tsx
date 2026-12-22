import { useEffect, useMemo, useRef, useState } from 'react';
import { captionClips, clipById, shortDuration, type Clip } from '@clipora/core';
import { edit, editor, getPlayhead, onPlayhead, toast, useEditor } from '../state/editor';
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
import { IconExport, IconUpload } from './icons';
import { CAPTION_FORMATS, downloadCaptions } from '../state/captionExport';
import { autoLyrics, setLyricsText, startTapping, useLyrics } from '../state/lyricsActions';
import { WORD_ANIMS, autoKeywords, captionLanguage, captionSets, clearKeywords, isKeyword, KEYWORD_COLOR, lyricLines, textWords, toggleKeyword, TRANSLATE_LANGUAGES, translationSteps, usesM2M } from '@clipora/core';
import { stopTranslating, translateCaptions, useTranslateJob, type TranslateMode } from '../state/translateActions';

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
      <WordAnimSection c={c} />
      <KeywordSection c={c} />
      <TranslateSection group={group} />
      <CaptionExportSection group={group} />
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

/** Translate a caption set into another language, as a new set in its place or as a second line under it. */
function TranslateSection({ group }: { group: string }) {
  const project = useEditor((s) => s.project);
  const guessed = useMemo(() => captionLanguage(project, group), [project, group]);
  const [from, setFrom] = useState<string | null>(null);
  const src = from ?? guessed;
  const [to, setTo] = useState(() => localStorage.getItem('clipora.translateTo') ?? (guessed === 'en' ? 'es' : 'en'));
  const job = useTranslateJob((s) => s);
  const working = job.phase !== 'idle';
  const route = translationSteps(src, to);
  const go = (mode: TranslateMode) => {
    localStorage.setItem('clipora.translateTo', to);
    void translateCaptions(group, src, to, mode);
  };
  return (
    <div className="insp-section translate-section" data-testid="translate">
      <h4>Translate</h4>
      <label className="field">
        <span>From</span>
        <select className="input" aria-label="Translate from" value={src} onChange={(e) => setFrom(e.target.value)} disabled={working}>
          {TRANSLATE_LANGUAGES.map((l) => (
            <option key={l.id} value={l.id}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      <label className="field">
        <span>To</span>
        <select className="input" aria-label="Translate to" value={to} onChange={(e) => setTo(e.target.value)} disabled={working}>
          {TRANSLATE_LANGUAGES.map((l) => (
            <option key={l.id} value={l.id} disabled={!translationSteps(src, l.id)?.length}>
              {l.label}
            </option>
          ))}
        </select>
      </label>
      {working ? (
        <div className="job-progress" data-testid="translate-progress">
          <div className="job-bar">
            <span style={{ width: `${Math.round(job.progress * 100)}%` }} />
          </div>
          <div className="job-row">
            <span>{job.label}</span>
            <button className="btn small" onClick={stopTranslating}>
              Stop
            </button>
          </div>
        </div>
      ) : (
        <div className="tr-actions">
          <button className="btn small primary" disabled={!route?.length} onClick={() => go('replace')} data-testid="translate-replace" title="A new caption set in the other language takes the place of these captions">
            Translate
          </button>
          <button className="btn small" disabled={!route?.length} onClick={() => go('bilingual')} data-testid="translate-bilingual" title="Both languages show, the translation under the original">
            Bilingual
          </button>
        </div>
      )}
      <p className="kf-hint">
        {!route
          ? `Clipora can't translate ${TRANSLATE_LANGUAGES.find((l) => l.id === src)?.label} to ${TRANSLATE_LANGUAGES.find((l) => l.id === to)?.label} yet.`
          : !route.length
            ? 'Pick another language to translate to.'
            : 'The translation model runs on this device. Translate hides these captions and puts the new language in their place; Bilingual shows both.'}
        {usesM2M(route) && <span data-testid="translate-big"> This pair uses a translation model of about 630 MB, downloaded the first time.</span>}
      </p>
    </div>
  );
}

/** Saves this caption set as a subtitle file, with its translation under each line when it has one. */
function CaptionExportSection({ group }: { group: string }) {
  const project = useEditor((s) => s.project);
  const set = useMemo(() => captionSets(project).find((x) => x.group === group), [project, group]);
  const [both, setBoth] = useState(false);
  if (!set) return null;
  const partner = set.partner ? captionSets(project).find((x) => x.group === set.partner) : undefined;
  return (
    <div className="insp-section" data-testid="caption-export">
      <h4>Save as a file</h4>
      {partner && (
        <div className="field switch-field">
          <span>With {partner.label.replace(/ captions( \d+)?$/, '')} under each line</span>
          <button type="button" role="switch" aria-checked={both} aria-label="Both languages in one file" className={'switch' + (both ? ' on' : '')} onClick={() => setBoth(!both)}>
            <span />
          </button>
        </div>
      )}
      <div className="tr-actions" role="group" aria-label="Save captions as">
        {CAPTION_FORMATS.map((f) => (
          <button key={f.id} className="btn small" aria-label={`Save as ${f.label}`} onClick={() => void downloadCaptions(group, f.id, both && !!partner)}>
            <IconExport size={14} /> {f.label}
          </button>
        ))}
      </div>
      <p className="kf-hint">SRT and VTT work on YouTube and most video sites and players; TXT is the words alone.</p>
    </div>
  );
}

/** Key words: picked for every line of the set and drawn in a colour of their own; a tap on a word of the selected line adds or takes it off. */
function KeywordSection({ c }: { c: Clip }) {
  const group = c.caption!.group;
  const on = !!c.text?.keyColor;
  const words = textWords(c.text?.content ?? '');
  const pick = () => {
    let n = 0;
    edit((d) => {
      n = autoKeywords(d, group);
      for (const x of captionClips(d, group)) if (!x.text!.keyColor) x.text = { ...x.text!, keyColor: KEYWORD_COLOR };
    });
    toast(n ? `Marked ${n} key ${n === 1 ? 'word' : 'words'}` : 'No key words stood out in these captions');
  };
  const toggle = (w: string) =>
    edit((d) => {
      const x = clipById(d, c.id);
      if (!x || !toggleKeyword(x, w)) return false;
      if (!x.text!.keyColor) for (const y of captionClips(d, group)) y.text = { ...y.text!, keyColor: KEYWORD_COLOR };
    });
  return (
    <div className="insp-section" data-testid="keywords">
      <h4 className="toggle-head">
        <span className="h4-title">Key words</span>
        <button
          type="button"
          role="switch"
          aria-checked={on}
          aria-label="Colour key words"
          className={'switch' + (on ? ' on' : '')}
          onClick={() => styleCaptionGroup(c.id, { keyColor: on ? null : KEYWORD_COLOR })}
        >
          <span />
        </button>
      </h4>
      {on && <ColorField label="Key word colour" value={c.text!.keyColor!} apply={(d, v) => styleGroupIn(d, c.id, { keyColor: v })} />}
      <div className="tr-actions" style={{ marginTop: 6 }}>
        <button className="btn small" onClick={pick}>
          Pick key words
        </button>
        <button className="btn small" disabled={!captionClips(editor.get().project, group).some((x) => x.caption?.keywords?.length)} onClick={() => edit((d) => clearKeywords(d, group))}>
          Clear
        </button>
      </div>
      {words.length > 0 && (
        <>
          <p className="kf-hint">Tap the words of this line to mark them or take them off.</p>
          <div className="kw-words" role="group" aria-label="Words of this caption">
            {words.map((x, i) => {
              const k = isKeyword(c, x.w);
              return (
                <button key={i} type="button" className={'kw-word' + (k ? ' on' : '')} aria-pressed={k} onClick={() => toggle(x.w)}>
                  {x.w}
                </button>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

/** Word by word: each word shows when it's spoken, with an entrance, or the caption shows one word at a time. */
function WordAnimSection({ c }: { c: Clip }) {
  const a = c.text?.wordAnim ?? null;
  const timed = !!c.caption?.words?.length;
  return (
    <div className="insp-section" data-testid="word-anim">
      <h4>Word by word</h4>
      <div className="retouch-looks" role="group" aria-label="Word by word">
        <button type="button" className={'retouch-look' + (!a ? ' on' : '')} aria-pressed={!a} onClick={() => styleCaptionGroup(c.id, { wordAnim: null })}>
          Off
        </button>
        {WORD_ANIMS.map((x) => (
          <button
            key={x.id}
            type="button"
            className={'retouch-look' + (a?.style === x.id ? ' on' : '')}
            aria-pressed={a?.style === x.id}
            data-anim={x.id}
            title={x.hint}
            onClick={() => styleCaptionGroup(c.id, { wordAnim: { style: x.id, one: a?.one } })}
          >
            {x.name}
          </button>
        ))}
      </div>
      {a && (
        <div className="field switch-field" style={{ marginTop: 6 }}>
          <span>One word at a time</span>
          <button
            type="button"
            role="switch"
            aria-checked={!!a.one}
            aria-label="One word at a time"
            className={'switch' + (a.one ? ' on' : '')}
            onClick={() => styleCaptionGroup(c.id, { wordAnim: { style: a.style, one: !a.one || undefined } })}
          >
            <span />
          </button>
        </div>
      )}
      <p className="kf-hint">
        {timed ? 'Each word shows as it is spoken.' : 'These captions have no word times, so their words are spread over each line by length.'}
      </p>
    </div>
  );
}
