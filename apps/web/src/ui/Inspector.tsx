import { changeRatio, fitTextNow } from '../state/fitActions';
import { BlendSection } from './BlendPanel';
import { BubbleSection } from './BubblePanel';
import { WordArtSection } from './WordArtPanel';
import { AnimatedPicSection } from './AnimatedPicPanel';
import { TabStrip } from './TabStrip';
import {
  RATIO_LIST,
  isTall,
  RATIOS,
  clipById,
  setSpeed,
  setValue,
  trimClip,
  valueAt,
  clipKeyTimes,
  getAnimated,
  hasKeys,
  isLayerKind,
  keyIndexAt,
  removeKey,
  setAnimated,
  setKey,
  toggleKey,
  type AnimatedProp,
  type Clip,
  type Project,
  textAppearance,
  type TextStyle,
  remapSpans,
} from '@clipora/core';
import { SpeechSource, TtsSection } from './TtsPanel';
import { beginGesture, editor, edit, endGesture, getPlayhead, gestureUpdate, onPlayhead, toast, useEditor } from '../state/editor';
import { deleteSelection } from '../state/actions';
import { keyCaps, openShortcutSheet, shortcutById, useKeymapVersion, withKeys } from './shortcuts';
import { CompoundSection } from './CompoundPanel';
import { createCompound } from '../state/compoundActions';
import { CamerasSection } from './MulticamPanel';
import { createMulticam, useMulticamJob } from '../state/multicamActions';
import { IconCompound } from './icons';
import { getMedia, mediaDuration } from '../media/library';
import { SpeedSection } from './SpeedPanel';
import { BeatHitsSection } from './BeatHitsPanel';
import { DubSection } from './DubPanel';
import { canBeatHit, multicamBlocker, multicamOf } from '@clipora/core';
import { SoundSwitch, SoundTools } from './AudioPanel';
import { StickerSection } from './StickersPanel';
import { VisualizerSection } from './VisualizerPanel';
import { PanZoomSection } from './PanZoomPanel';
import { Zoom3dSection } from './Zoom3dPanel';
import { EraseSection } from './ErasePanel';
import { ScrollSection } from './ScrollPanel';
import { PartStyleSection } from './PartStylePanel';
import { FontField } from './FontPanel';
import { ColorField, Field, KeyButton, RatioShape, SliderField, type KeyframeControl } from './controls';
import { player } from '../engine/player';
import { keyTime } from '../state/keys';
import { TEXT_LOOKS, lookPreviewCss } from './textStyles';
import { AnimationSection } from './AnimationPanel';
import { kfControl, localT, withClip } from './kf';
import { TransitionSection } from './TransitionsPanel';
import { AdjustSection } from './GradePanel';
import { EffectSection } from './EffectsPanel';
import { MaskSection } from './MaskPanel';
import { ChromaSection } from './ChromaPanel';
import { CutoutSection } from './CutoutPanel';
import { ReframeSection } from './ReframePanel';
import { MotionBlurSection, SmoothSection, StabilizeSection } from './MotionPanel';
import { TrackedNote, TrackSection } from './TrackPanel';
import { ScenesSection } from './ScenePanel';
import { QualitySection } from './QualityPanel';
import { RetouchSection } from './RetouchPanel';
import { RelightSection } from './RelightPanel';
import { StylizeSection } from './StylizePanel';
import { UpscaleSection } from './UpscalePanel';
import { CaptionListSection } from './CaptionsPanel';
import { TemplateSection } from './TextTemplatesPanel';
import { styleTargets } from '../state/captionActions';
import { BackgroundEditor, BackgroundSection, FrameSection } from './FramePanel';
import { Fragment, useEffect, useRef, useState } from 'react';
import { promptDialog } from './dialogs';
import { saveAsTemplate } from '../state/templateActions';
import { KeyCurveField } from './CurveEditor';

function usePlayheadTick(): number {
  const [t, setT] = useState(getPlayhead());
  useEffect(() => {
    let raf = 0;
    return onPlayhead((v) => {
      cancelAnimationFrame(raf);
      // While playing, one update a frame; a seek while paused shows at once, so a keyframe's controls never linger
      if (editor.get().playing) raf = requestAnimationFrame(() => setT(v));
      else setT(v);
    });
  }, []);
  return t;
}

/** Clip-local time used when reading or writing animated values. */

// ---------- keyframes ----------

const TRANSFORM_PROPS: AnimatedProp[] = ['scale', 'x', 'y', 'rotation', 'opacity'];


const IconKeyPrev = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M8.5 3.5 5 7l3.5 3.5" />
  </svg>
);
const IconKeyNext = () => (
  <svg width="14" height="14" viewBox="0 0 14 14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
    <path d="M5.5 3.5 9 7l-3.5 3.5" />
  </svg>
);

/**
 * Keyframe controls for a group of properties: jump to the previous or next key on the clip, add or remove keys for
 * every property in the group at the playhead, and pick the curve that leads out of the key under the playhead.
 */
function KeyNav({ c, t, props, label }: { c: Clip; t: number; props: AnimatedProp[]; label: string }) {
  const fps = useEditor((s) => s.project.fps);
  const kt = keyTime(c, t, fps);
  const times = clipKeyTimes(c);
  const lt = t - c.start;
  const prev = [...times].reverse().find((x) => x < lt - 1 / 240);
  const next = times.find((x) => x > lt + 1 / 240);
  const onProps = kt === null ? [] : props.filter((p) => keyIndexAt(getAnimated(c, p), kt) >= 0);
  const anyAnimated = props.some((p) => hasKeys(getAnimated(c, p)));
  const jump = (x: number | undefined) => {
    if (x === undefined) return;
    player.pause();
    player.seek(c.start + x);
  };
  const toggleAll = () => {
    const at = keyTime(c, getPlayhead(), fps);
    if (at === null) return;
    const removing = props.some((p) => keyIndexAt(getAnimated(c, p), at) >= 0);
    edit(
      withClip(c.id, (cc) => {
        for (const p of props) {
          const a = getAnimated(cc, p);
          setAnimated(cc, p, removing ? removeKey(a, at) : setKey(a, at, valueAt(a, at)));
        }
      }),
    );
  };
  return (
    <span className="kf-nav">
      <button className="icon-btn" disabled={prev === undefined} onClick={() => jump(prev)} aria-label={`Previous keyframe (${label})`} title="Previous keyframe">
        <IconKeyPrev />
      </button>
      <KeyButton label={label} k={{ on: onProps.length > 0, animated: anyAnimated, disabled: kt === null, toggle: toggleAll }} />
      <button className="icon-btn" disabled={next === undefined} onClick={() => jump(next)} aria-label={`Next keyframe (${label})`} title="Next keyframe">
        <IconKeyNext />
      </button>
    </span>
  );
}

function ProjectPanel() {
  useKeymapVersion(); // tooltips show the person's own keys
  const p = useEditor((s) => s.project);
  return (
    <>
      <div className="insp-section">
        <h4>Canvas</h4>
        <div className="ratio-grid" style={{ marginTop: 10 }}>
          {RATIO_LIST.map((r) => (
            <button key={r} className={p.ratio === r ? 'on' : ''} onClick={() => changeRatio(r)} aria-pressed={p.ratio === r}>
              <RatioShape w={RATIOS[r][0]} h={RATIOS[r][1]} size={20} />
              {r}
            </button>
          ))}
        </div>
        <p className="muted" style={{ margin: '10px 0 6px', fontSize: 12 }}>
          Changing the shape keeps captions and text inside the frame{isTall(p.width, p.height) ? ', clear of the bars phone apps show at the top and bottom' : ''}.
        </p>
        <button className="btn" data-testid="fit-text" onClick={() => fitTextNow()} title="Move and size every caption and text so it sits inside the frame">
          Fit text to frame
        </button>
      </div>
      <div className="insp-section">
        <h4>Background</h4>
        <p className="muted" style={{ margin: '2px 0 8px', fontSize: 12 }}>
          Fills the space around media that doesn't match the canvas shape. A clip can have its own in its Basic tab.
        </p>
        <BackgroundEditor clipId={null} />
      </div>
      <div className="insp-section">
        <h4>Frame rate</h4>
        <Field label="Project fps">
          <select className="input" value={p.fps} onChange={(e) => edit((d) => void (d.fps = +e.target.value))}>
            {[24, 25, 30, 50, 60].map((f) => (
              <option key={f} value={f}>
                {f} fps
              </option>
            ))}
          </select>
        </Field>
      </div>
      <div className="insp-section">
        <h4>Template</h4>
        <p className="muted" style={{ margin: '2px 0 8px', fontSize: 12 }}>
          Keep this edit's text, music, looks and timing, and fill it with other clips next time. Its videos and photos become numbered spots.
        </p>
        <button
          className="btn"
          style={{ width: '100%' }}
          onClick={async () => {
            const name = await promptDialog({ title: 'Save as template', label: 'Template name', value: p.name, action: 'Save' });
            if (name) await saveAsTemplate(name);
          }}
        >
          Save as template
        </button>
      </div>
      <div className="insp-section">
        <h4>Shortcuts</h4>
        <div className="shortcuts" style={{ marginTop: 8 }}>
          {['play', 'split', 'delete', 'undo', 'redo', 'copy', 'paste', 'frame-fwd', 'del-left', 'marker'].map((id) => {
            const sc = shortcutById(id)!;
            return (
              <Fragment key={id}>
                <span className="kbd">{sc.keys[0] ? keyCaps(sc.keys[0]).join(' ') : '–'}</span> {sc.label}
              </Fragment>
            );
          })}
        </div>
        <button className="btn" style={{ marginTop: 10, width: '100%' }} onClick={openShortcutSheet}>
          All keyboard shortcuts
        </button>
      </div>
    </>
  );
}

function TransformSection({ c, t }: { c: Clip; t: number }) {
  const p = useEditor((s) => s.project);
  const lt = localT(c, t);
  const tr = c.transform;
  const set = (prop: 'x' | 'y' | 'scale' | 'rotation' | 'opacity') => (d: Project, v: number) =>
    withClip(c.id, (cc) => {
      const at = keyTime(cc, getPlayhead(), d.fps) ?? localT(cc, getPlayhead());
      cc.transform[prop] = setValue(cc.transform[prop], at, v);
    })(d);
  const kf = (prop: AnimatedProp) => kfControl(c, prop, t, p.fps);
  const keyed = TRANSFORM_PROPS.some((x) => hasKeys(getAnimated(c, x)));
  return (
    <div className="insp-section">
      <h4>
        <span className="h4-title">Transform</span>
        <KeyNav c={c} t={t} props={TRANSFORM_PROPS} label="transform" />
        <button
          className="reset"
          onClick={() =>
            edit(
              withClip(c.id, (cc) => {
                cc.transform = { x: { value: 0 }, y: { value: 0 }, scale: { value: 1 }, rotation: { value: 0 }, opacity: { value: 1 } };
              }),
            )
          }
        >
          Reset
        </button>
      </h4>
      <SliderField label="Scale" value={valueAt(tr.scale, lt)} min={0.05} max={5} step={0.01} toDisplay={(v) => v * 100} fromDisplay={(v) => v / 100} suffix="%" apply={set('scale')} keyframe={kf('scale')} />
      <SliderField
        label="Position X"
        value={valueAt(tr.x, lt)}
        min={-1}
        max={1}
        step={0.001}
        toDisplay={(v) => v * p.width}
        fromDisplay={(v) => v / p.width}
        apply={set('x')} keyframe={kf('x')}
      />
      <SliderField
        label="Position Y"
        value={valueAt(tr.y, lt)}
        min={-1}
        max={1}
        step={0.001}
        toDisplay={(v) => v * p.height}
        fromDisplay={(v) => v / p.height}
        apply={set('y')} keyframe={kf('y')}
      />
      <SliderField label="Rotation" value={valueAt(tr.rotation, lt)} min={-360} max={360} step={1} suffix="°" apply={set('rotation')} keyframe={kf('rotation')} />
      <SliderField label="Opacity" value={valueAt(tr.opacity, lt)} min={0} max={1} step={0.01} toDisplay={(v) => v * 100} fromDisplay={(v) => v / 100} suffix="%" apply={set('opacity')} keyframe={kf('opacity')} />
      <KeyCurveField c={c} t={t} props={TRANSFORM_PROPS} />
      {keyed && (
        <p className="muted kf-hint">Moving a slider while the clip has keyframes adds or updates a keyframe at the playhead.</p>
      )}
    </div>
  );
}

function DurationSection({ c }: { c: Clip }) {
  return (
    <div className="insp-section">
      <h4>Duration</h4>
      <SliderField
        label="Length"
        value={c.duration}
        min={0.1}
        max={60}
        step={0.1}
        decimals={1}
        suffix="s"
        apply={(d, v) => {
          const cc = clipById(d, c.id);
          if (cc) trimClip(d, cc.id, 'end', cc.start + v, mediaDuration);
        }}
      />
    </div>
  );
}

function AudioSection({ c, t }: { c: Clip; t: number }) {
  const fps = useEditor((s) => s.project.fps);
  const lt = localT(c, t);
  const m = getMedia(c.mediaId);
  const noSound = c.kind === 'video' && m && (m.audioState === 'failed' || !m.asset.hasAudio);
  if (noSound) return <p className="muted" style={{ padding: '14px 0' }}>This clip has no sound.</p>;
  if (c.muted)
    return (
      <div className="insp-section">
        <SoundSwitch c={c} />
        <p className="kf-hint">{c.kind === 'video' ? 'This clip’s own sound is off. If you separated it, the sound is on its own track below.' : 'This clip is muted.'}</p>
      </div>
    );
  return (
    <>
      <div className="insp-section">
        <SoundSwitch c={c} />
      </div>
      <div className="insp-section">
        <h4>
          <span className="h4-title">Volume</span>
          <KeyNav c={c} t={t} props={['volume']} label="volume" />
        </h4>
        <SliderField
          label="Volume"
          value={valueAt(c.volume, lt)}
          min={0}
          max={5}
          step={0.01}
          toDisplay={(v) => v * 100}
          fromDisplay={(v) => v / 100}
          suffix="%"
          apply={(d, v) =>
            withClip(c.id, (cc) => (cc.volume = setValue(cc.volume, keyTime(cc, getPlayhead(), d.fps) ?? localT(cc, getPlayhead()), v)))(d)
          }
          keyframe={kfControl(c, 'volume', t, fps)}
        />
        <KeyCurveField c={c} t={t} props={['volume']} />
      </div>
      <div className="insp-section">
        <h4>Fade</h4>
        <SliderField label="Fade in" value={c.fadeIn} min={0} max={Math.min(10, c.duration)} step={0.1} decimals={1} suffix="s" apply={(d, v) => withClip(c.id, (cc) => (cc.fadeIn = v))(d)} />
        <SliderField label="Fade out" value={c.fadeOut} min={0} max={Math.min(10, c.duration)} step={0.1} decimals={1} suffix="s" apply={(d, v) => withClip(c.id, (cc) => (cc.fadeOut = v))(d)} />
      </div>
      {c.kind !== 'compound' && <SoundTools c={c} t={t} />}
    </>
  );
}

const CASES: { id: TextStyle['textCase']; label: string; title: string }[] = [
  { id: 'none', label: 'Aa', title: 'As typed' },
  { id: 'upper', label: 'AA', title: 'All capitals' },
  { id: 'lower', label: 'aa', title: 'All lower case' },
  { id: 'title', label: 'Ab', title: 'Capital first letters' },
];

const pct = { toDisplay: (v: number) => v * 100, fromDisplay: (v: number) => v / 100, suffix: '%' };

/** A section heading with an on/off switch, for parts of a style that can be left off. */
function ToggleHead({ title, on, set }: { title: string; on: boolean; set: (on: boolean) => void }) {
  return (
    <h4 className="toggle-head">
      <span className="h4-title">{title}</span>
      <button type="button" role="switch" aria-checked={on} aria-label={title} className={'switch' + (on ? ' on' : '')} onClick={() => set(!on)}>
        <span />
      </button>
    </h4>
  );
}

function TextSection({ c }: { c: Clip }) {
  const s = c.text!;
  const setStyle = (patch: Partial<TextStyle>) =>
    edit((d) => {
      const cc = clipById(d, c.id);
      if (!cc?.text) return false;
      // A caption's look reaches its whole set unless that is switched off; its words stay its own.
      const { content, ...look } = patch;
      for (const x of styleTargets(d, cc)) x.text = { ...x.text!, ...look };
      if (content !== undefined) {
        cc.text = { ...cc.text, content };
        cc.name = content.split('\n')[0]!.slice(0, 40) || 'Text';
      }
    });
  /** The apply function for one field, for sliders and colour pickers. */
  const tf =
    <K extends keyof TextStyle>(key: K) =>
    (d: Project, v: TextStyle[K]) => {
      const cc = clipById(d, c.id);
      if (!cc?.text) return false;
      for (const x of styleTargets(d, cc)) x.text = { ...x.text!, [key]: v };
    };
  const [content, setContent] = useState(s.content);
  useEffect(() => setContent(s.content), [s.content, c.id]);
  // Typing shows on the canvas as you go, and one typing session is one undo step. The session also ends when the
  // box goes away (another clip picked, or the timeline clicked), so nothing typed is lost.
  const typing = useRef(false);
  const startTyping = () => {
    beginGesture();
    typing.current = true;
  };
  const stopTyping = () => {
    if (!typing.current) return;
    typing.current = false;
    endGesture();
  };
  useEffect(() => stopTyping, [c.id]);
  const typeText = (v: string) => {
    setContent(v);
    if (!typing.current) startTyping();
    gestureUpdate((d) => {
      const cc = clipById(d, c.id);
      if (!cc?.text) return false;
      // Styled words keep their style as the text around them changes.
      const spans = remapSpans(cc.text.spans, cc.text.content, v);
      cc.text = { ...cc.text, content: v, spans };
      if (!spans.length) delete cc.text.spans;
      cc.name = v.split('\n')[0]!.slice(0, 40) || 'Text';
    });
  };
  const otherTexts = useEditor((st) => st.project.clips.filter((x) => x.kind === 'text' && x.id !== c.id).length);
  const applyToAll = () => {
    const look = textAppearance(s);
    edit((d) => {
      for (const x of d.clips) if (x.kind === 'text' && x.id !== c.id) x.text = { ...x.text!, ...look };
    });
    toast(`Style copied to ${otherTexts} other text ${otherTexts === 1 ? 'clip' : 'clips'}`);
  };
  return (
    <>
      <div className="insp-section">
        <h4>Text</h4>
        <textarea
          className="input"
          aria-label="Text"
          value={content}
          onFocus={startTyping}
          onChange={(e) => typeText(e.target.value)}
          onBlur={stopTyping}
          style={{ marginTop: 8 }}
        />
      </div>
      <PartStyleSection key={'ps' + c.id} c={c} />
      <div className="insp-section">
        <h4>Looks</h4>
        <div className="look-grid" role="list">
          {TEXT_LOOKS.map((l) => (
            <button key={l.name} type="button" role="listitem" className="look-btn" aria-label={`Look: ${l.name}`} title={l.name} onClick={() => setStyle(l.look)}>
              <span style={{ fontFamily: `"${s.font}", Inter`, ...lookPreviewCss(l.look) }}>Aa</span>
            </button>
          ))}
        </div>
        {otherTexts > 0 && (
          <button type="button" className="btn small" style={{ marginTop: 8, width: '100%' }} onClick={applyToAll}>
            Use this style on all text
          </button>
        )}
      </div>
      <div className="insp-section">
        <h4>Basic</h4>
        <FontField value={s.font} onChange={(font) => setStyle({ font })} />
        <SliderField label="Size" value={s.size} min={12} max={400} step={1} apply={tf('size')} />
        <div className="field">
          <span>Style</span>
          <div className="style-row">
            <button className={'icon-btn' + (s.bold ? ' on' : '')} aria-pressed={s.bold} aria-label="Bold" onClick={() => setStyle({ bold: !s.bold })}>
              B
            </button>
            <button className={'icon-btn' + (s.italic ? ' on' : '')} aria-pressed={s.italic} aria-label="Italic" onClick={() => setStyle({ italic: !s.italic })} style={{ fontStyle: 'italic' }}>
              I
            </button>
            <button className={'icon-btn' + (s.underline ? ' on' : '')} aria-pressed={s.underline} aria-label="Underline" onClick={() => setStyle({ underline: !s.underline })} style={{ textDecoration: 'underline' }}>
              U
            </button>
          </div>
        </div>
        <div className="field">
          <span>Case</span>
          <div className="seg">
            {CASES.map((x) => (
              <button key={x.id} type="button" className={s.textCase === x.id ? 'on' : ''} aria-pressed={s.textCase === x.id} aria-label={x.title} title={x.title} onClick={() => setStyle({ textCase: x.id })}>
                {x.label}
              </button>
            ))}
          </div>
        </div>
        <ColorField label="Color" value={s.color} apply={tf('color')} />
        <SliderField label="Letter spacing" value={s.letterSpacing} min={-10} max={60} step={0.5} decimals={1} apply={tf('letterSpacing')} />
        <SliderField label="Line spacing" value={s.lineHeight} min={0.6} max={3} step={0.05} decimals={2} apply={tf('lineHeight')} />
        <div className="field">
          <span>Align</span>
          <div className="style-row">
            {(['left', 'center', 'right'] as const).map((a) => (
              <button key={a} className={'icon-btn' + (s.align === a ? ' on' : '')} aria-label={`Align ${a}`} aria-pressed={s.align === a} onClick={() => setStyle({ align: a })}>
                <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                  <path d={a === 'left' ? 'M2 4h12M2 8h8M2 12h10' : a === 'center' ? 'M2 4h12M4 8h8M3 12h10' : 'M2 4h12M6 8h8M4 12h10'} />
                </svg>
              </button>
            ))}
          </div>
        </div>
      </div>
      <div className="insp-section">
        <ToggleHead title="Outline" on={s.strokeWidth > 0} set={(on) => setStyle({ strokeWidth: on ? 4 : 0 })} />
        {s.strokeWidth > 0 && (
          <>
            <ColorField label="Outline color" value={s.strokeColor} apply={tf('strokeColor')} />
            <SliderField label="Thickness" value={s.strokeWidth} min={0.5} max={20} step={0.5} decimals={1} apply={tf('strokeWidth')} />
          </>
        )}
      </div>
      <div className="insp-section">
        <ToggleHead title="Background" on={!!s.background} set={(on) => setStyle({ background: on ? s.background ?? '#000000' : null, bgOpacity: on && !s.background ? 0.6 : s.bgOpacity })} />
        {s.background && (
          <>
            <ColorField label="Box color" value={s.background} apply={tf('background')} />
            <SliderField label="Box opacity" value={s.bgOpacity} min={0} max={1} step={0.01} {...pct} apply={tf('bgOpacity')} />
            <SliderField label="Roundness" value={s.bgRadius} min={0} max={1} step={0.01} {...pct} apply={tf('bgRadius')} />
            <SliderField label="Box height" value={s.bgPadY} min={0} max={1.5} step={0.01} {...pct} apply={tf('bgPadY')} />
            <SliderField label="Box width" value={s.bgPadX} min={0} max={1.5} step={0.01} {...pct} apply={tf('bgPadX')} />
          </>
        )}
      </div>
      <div className="insp-section">
        <ToggleHead title="Shadow" on={s.shadow} set={(on) => setStyle({ shadow: on })} />
        {s.shadow && (
          <>
            <ColorField label="Shadow color" value={s.shadowColor} apply={tf('shadowColor')} />
            <SliderField label="Shadow opacity" value={s.shadowOpacity} min={0} max={1} step={0.01} {...pct} apply={tf('shadowOpacity')} />
            <SliderField label="Blur" value={s.shadowBlur} min={0} max={0.5} step={0.005} {...pct} apply={tf('shadowBlur')} />
            <SliderField label="Distance" value={s.shadowDistance} min={0} max={0.5} step={0.005} {...pct} apply={tf('shadowDistance')} />
            <SliderField label="Angle" value={s.shadowAngle} min={-180} max={180} step={1} suffix="°" apply={tf('shadowAngle')} />
          </>
        )}
      </div>
      <div className="insp-section">
        <ToggleHead title="Glow" on={s.glow > 0} set={(on) => setStyle({ glow: on ? 0.3 : 0 })} />
        {s.glow > 0 && (
          <>
            <ColorField label="Glow color" value={s.glowColor} apply={tf('glowColor')} />
            <SliderField label="Strength" value={s.glow} min={0.02} max={1} step={0.01} {...pct} apply={tf('glow')} />
          </>
        )}
      </div>
      <div className="insp-section">
        <h4 className="toggle-head">
          <span className="h4-title">Curve</span>
          {s.curve !== 0 && (
            <button type="button" className="reset" onClick={() => setStyle({ curve: 0 })}>
              Straighten
            </button>
          )}
        </h4>
        <SliderField label="Bend" value={s.curve} min={-100} max={100} step={1} apply={tf('curve')} />
        {s.curve !== 0 && s.underline && (
          <p className="muted" style={{ fontSize: 12, margin: '4px 0 0' }}>
            Underline is hidden while text is curved.
          </p>
        )}
      </div>
    </>
  );
}

type TabDef = { id: string; label: string };

function tabsFor(c: Clip): TabDef[] {
  switch (c.kind) {
    case 'video':
      return [
        ...(multicamOf(c) ? [{ id: 'cameras', label: 'Cameras' }] : []),
        { id: 'video', label: 'Video' },
        { id: 'anim', label: 'Animation' },
        { id: 'adjust', label: 'Adjust' },
        { id: 'retouch', label: 'Retouch' },
        { id: 'mask', label: 'Mask' },
        { id: 'track', label: 'Tracking' },
        { id: 'cutout', label: 'Cutout' },
        { id: 'remove', label: 'AI remove' },
        { id: 'audio', label: 'Audio' },
        { id: 'speed', label: 'Speed' },
      ];
    case 'image':
      return [
        { id: 'video', label: 'Picture' },
        { id: 'anim', label: 'Animation' },
        { id: 'adjust', label: 'Adjust' },
        { id: 'retouch', label: 'Retouch' },
        { id: 'mask', label: 'Mask' },
        { id: 'cutout', label: 'Cutout' },
        { id: 'remove', label: 'AI remove' },
      ];
    case 'color':
      return [
        { id: 'video', label: 'Color' },
        { id: 'anim', label: 'Animation' },
      ];
    case 'visualizer':
      return [
        { id: 'visualizer', label: 'Visualizer' },
        { id: 'anim', label: 'Animation' },
      ];
    case 'sticker':
      return [
        { id: 'sticker', label: 'Sticker' },
        { id: 'anim', label: 'Animation' },
      ];
    case 'text':
      if (c.textTemplate)
        return [
          { id: 'template', label: 'Template' },
          { id: 'anim', label: 'Animation' },
          { id: 'tts', label: 'Text to speech' },
          { id: 'video', label: 'Basic' },
        ];
      return [
        { id: 'text', label: 'Text' },
        ...(c.caption ? [{ id: 'captions', label: 'Captions' }] : []),
        { id: 'bubble', label: 'Bubble' },
        { id: 'wordart', label: 'Word art' },
        { id: 'anim', label: 'Animation' },
        { id: 'tts', label: 'Text to speech' },
        { id: 'video', label: 'Basic' },
      ];
    case 'audio':
      return [
        { id: 'audio', label: 'Audio' },
        { id: 'speed', label: 'Speed' },
      ];
    case 'effect':
      return [{ id: 'effect', label: 'Effect' }];
    case 'filter':
      return [{ id: 'adjust', label: 'Filter' }];
    case 'adjust':
      return [{ id: 'adjust', label: 'Adjust' }];
    case 'compound':
      return [
        { id: 'compound', label: 'Compound' },
        { id: 'video', label: 'Basic' },
        { id: 'anim', label: 'Animation' },
        { id: 'adjust', label: 'Adjust' },
        { id: 'mask', label: 'Mask' },
        { id: 'audio', label: 'Audio' },
      ];
  }
}

export function Inspector() {
  const selection = useEditor((s) => s.selection);
  const clip = useEditor((s) => (s.selection.length === 1 ? clipById(s.project, s.selection[0]!) : undefined));
  const tab = useEditor((s) => s.inspectorTab);
  const cut = useEditor((s) => s.transitionSel);
  const t = usePlayheadTick();

  let tabs: TabDef[] = [{ id: 'project', label: 'Project' }];
  if (clip) tabs = tabsFor(clip);
  else if (cut) tabs = [{ id: 'transition', label: 'Transition' }];
  else if (selection.length > 1) tabs = [{ id: 'multi', label: 'Selection' }];
  const active = tabs.find((x) => x.id === tab)?.id ?? tabs[0]!.id;

  return (
    <section className="panel inspector" aria-label="Properties">
      <TabStrip className="insp-tabs" label="Property tabs" active={active}>
        {tabs.map((x) => (
          <button key={x.id} role="tab" aria-selected={active === x.id} tabIndex={active === x.id ? 0 : -1} className={'insp-tab' + (active === x.id ? ' on' : '')} onClick={() => editor.set({ inspectorTab: x.id })}>
            {x.label}
          </button>
        ))}
      </TabStrip>
      <div className="insp-body">
        {!clip && selection.length === 0 && !cut && <ProjectPanel />}
        {!clip && selection.length === 0 && cut && <TransitionSection key={cut} aId={cut} />}
        {!clip && selection.length > 1 && (
          <div className="insp-section">
            <p>{selection.length} clips selected.</p>
            <div className="btn-row">
              <button className="btn" onClick={() => void createCompound()} data-testid="make-compound" title={withKeys('Put them in one compound clip', 'compound')}>
                <IconCompound size={14} /> Make compound clip
              </button>
              <button className="btn" onClick={deleteSelection}>
                Delete them
              </button>
            </div>
            <MulticamMake />
          </div>
        )}
        {clip && active === 'cameras' && multicamOf(clip) && <CamerasSection key={clip.multicam!.group} c={clip} />}
        {clip && active === 'video' && (
          <>
            {clip.kind === 'color' && (
              <div className="insp-section">
                <h4>Color</h4>
                <ColorField label="Fill" value={clip.color ?? '#000000'} apply={(d, v) => withClip(clip.id, (cc) => (cc.color = v))(d)} />
              </div>
            )}
            <TrackedNote c={clip} />
            <TransformSection c={clip} t={t} />
            <BlendSection c={clip} />
            {(clip.kind === 'video' || clip.kind === 'image') && <FrameSection c={clip} />}
            {(clip.kind === 'video' || clip.kind === 'image') && <PanZoomSection key={'pz' + clip.id} c={clip} />}
            {clip.kind === 'image' && <Zoom3dSection key={'z3' + clip.id} c={clip} />}
            {clip.kind === 'video' && <ScenesSection key={'sc' + clip.id} c={clip} />}
            {clip.kind === 'video' && <StabilizeSection key={'st' + clip.id} c={clip} />}
            {clip.kind === 'video' && <MotionBlurSection key={'mb' + clip.id} c={clip} />}
            {clip.kind === 'video' && <QualitySection key={'q' + clip.id} c={clip} />}
            {(clip.kind === 'video' || clip.kind === 'image') && <UpscaleSection key={'up' + clip.id} c={clip} />}
            {(clip.kind === 'video' || clip.kind === 'image') && <StylizeSection key={'sy' + clip.id} c={clip} />}
            {(clip.kind === 'video' || clip.kind === 'image') && <ReframeSection key={clip.id} c={clip} />}
            {clip.kind === 'image' && <AnimatedPicSection key={'ap' + clip.id} c={clip} />}
            {(clip.kind === 'image' || clip.kind === 'color' || clip.kind === 'text') && <DurationSection c={clip} />}
            <BackgroundSection c={clip} />
          </>
        )}
        {clip && active === 'visualizer' && clip.kind === 'visualizer' && (
          <>
            <VisualizerSection key={clip.id} c={clip} />
            <TransformSection c={clip} t={t} />
            <BlendSection c={clip} />
            <FrameSection c={clip} />
            <DurationSection c={clip} />
          </>
        )}
        {clip && active === 'sticker' && (
          <>
            <StickerSection c={clip} />
            <TrackedNote c={clip} />
            <TransformSection c={clip} t={t} />
            <BlendSection c={clip} />
            <FrameSection c={clip} />
            <DurationSection c={clip} />
          </>
        )}
        {clip && active === 'text' && clip.text && <TextSection c={clip} />}
        {clip && active === 'bubble' && clip.text && <BubbleSection c={clip} />}
        {clip && active === 'wordart' && clip.text && <WordArtSection c={clip} />}
        {clip && active === 'compound' && clip.kind === 'compound' && <CompoundSection key={clip.id} c={clip} />}
        {clip && active === 'template' && clip.textTemplate && <TemplateSection c={clip} />}
        {clip && active === 'captions' && clip.caption && <CaptionListSection c={clip} />}
        {clip && active === 'anim' && clip.kind === 'text' && !clip.textTemplate && <ScrollSection key={'sc' + clip.id} c={clip} />}
        {clip && active === 'anim' && <AnimationSection key={clip.id} c={clip} />}
        {clip && active === 'anim' && canBeatHit(clip) && <BeatHitsSection key={'bh' + clip.id} c={clip} />}
        {clip && active === 'tts' && clip.kind === 'text' && <TtsSection key={clip.id} c={clip} />}
        {clip && active === 'adjust' && <AdjustSection c={clip} t={t} />}
        {clip && active === 'effect' && <EffectSection c={clip} />}
        {clip && active === 'retouch' && <RetouchSection key={clip.id} c={clip} />}
        {clip && active === 'retouch' && (clip.kind === 'video' || clip.kind === 'image') && <RelightSection key={'rl' + clip.id} c={clip} />}
        {clip && active === 'mask' && <MaskSection c={clip} t={t} />}
        {clip && active === 'track' && clip.kind === 'video' && <TrackSection key={clip.id} c={clip} />}
        {clip && active === 'remove' && (clip.kind === 'image' || clip.kind === 'video') && <EraseSection key={'er' + clip.id} c={clip} />}
        {clip && active === 'cutout' && (
          <>
            <CutoutSection c={clip} />
            <ChromaSection c={clip} />
          </>
        )}
        {clip && (active === 'effect' || active === 'adjust') && isLayerKind(clip.kind) && <DurationSection c={clip} />}
        {clip && active === 'audio' && <SpeechSource c={clip} />}
        {clip && active === 'audio' && <AudioSection c={clip} t={t} />}
        {clip && active === 'audio' && (clip.kind === 'video' || clip.kind === 'audio') && !clip.dubOf && !clip.tts && <DubSection key={'dub' + clip.id} c={clip} />}
        {clip && active === 'speed' && (
          <>
            <SpeedSection c={clip} t={t} />
            <SmoothSection key={'sm' + clip.id} c={clip} />
          </>
        )}
      </div>
    </section>
  );
}

/** Selection tab: make a multi-camera clip from video clips of the same moment, one from each camera. */
function MulticamMake() {
  const why = useEditor((s) => (s.selection.every((id) => clipById(s.project, id)?.kind === 'video') ? multicamBlocker(s.project, s.selection) : 'not videos'));
  const [bySound, setBySound] = useState(true);
  const working = useMulticamJob((s) => s.phase === 'working');
  if (why === 'not videos') return null;
  return (
    <div className="mc-make" style={{ marginTop: 12 }}>
      <h4>Multi-camera</h4>
      <p className="kf-hint" style={{ marginTop: 0 }}>
        Recordings of the same moment from different cameras become one clip you can cut between. The first on the timeline is Camera 1.
      </p>
      <label className="reframe-all">
        <input type="checkbox" checked={bySound} onChange={(e) => setBySound(e.target.checked)} />
        Line them up by their sound
      </label>
      <div className="btn-row">
        <button className="btn primary" data-testid="make-multicam" disabled={!!why || working} onClick={() => void createMulticam(bySound)}>
          {working ? 'Lining up...' : 'Make multi-camera clip'}
        </button>
      </div>
      {why && <p className="kf-hint" data-testid="multicam-why">{why}</p>}
    </div>
  );
}
