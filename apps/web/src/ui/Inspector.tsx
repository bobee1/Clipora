import {
  RATIO_LIST,
  RATIOS,
  clipById,
  setRatio,
  setSpeed,
  setValue,
  trimClip,
  valueAt,
  type Clip,
  type Project,
  type TextStyle,
} from '@clipora/core';
import { editor, edit, getPlayhead, onPlayhead, useEditor } from '../state/editor';
import { deleteSelection } from '../state/actions';
import { getMedia, mediaDuration } from '../media/library';
import { TEXT_FONTS } from '../fonts';
import { ColorField, Field, RatioShape, SliderField } from './controls';
import { useEffect, useState } from 'react';

function usePlayheadTick(): number {
  const [t, setT] = useState(getPlayhead());
  useEffect(() => {
    let raf = 0;
    return onPlayhead((v) => {
      cancelAnimationFrame(raf);
      raf = requestAnimationFrame(() => setT(v));
    });
  }, []);
  return t;
}

/** Clip-local time used when reading or writing animated values. */
function localT(c: Clip, t: number): number {
  return Math.min(c.duration, Math.max(0, t - c.start));
}

function withClip(id: string, fn: (c: Clip, d: Project) => void) {
  return (d: Project) => {
    const c = clipById(d, id);
    if (c) fn(c, d);
  };
}

function ProjectPanel() {
  const p = useEditor((s) => s.project);
  return (
    <>
      <div className="insp-section">
        <h4>Canvas</h4>
        <div className="ratio-grid" style={{ marginTop: 10 }}>
          {RATIO_LIST.map((r) => (
            <button key={r} className={p.ratio === r ? 'on' : ''} onClick={() => edit((d) => setRatio(d, r))} aria-pressed={p.ratio === r}>
              <RatioShape w={RATIOS[r][0]} h={RATIOS[r][1]} size={20} />
              {r}
            </button>
          ))}
        </div>
      </div>
      <div className="insp-section">
        <h4>Background</h4>
        <p className="muted" style={{ margin: '2px 0 8px', fontSize: 12 }}>
          Fills the space around media that doesn't match the canvas shape.
        </p>
        <div className="seg">
          <button className={p.background.kind === 'blur' ? 'on' : ''} onClick={() => edit((d) => void (d.background.kind = 'blur'))}>
            Blur
          </button>
          <button className={p.background.kind === 'color' ? 'on' : ''} onClick={() => edit((d) => void (d.background.kind = 'color'))}>
            Color
          </button>
        </div>
        {p.background.kind === 'blur' ? (
          <SliderField label="Blur" value={p.background.blur} min={4} max={80} step={1} apply={(d, v) => void (d.background.blur = v)} />
        ) : (
          <ColorField label="Color" value={p.background.color} apply={(d, v) => void (d.background.color = v)} />
        )}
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
        <h4>Shortcuts</h4>
        <div className="shortcuts" style={{ marginTop: 8 }}>
          <span className="kbd">Space</span> Play or pause
          <span className="kbd">Ctrl B</span> Split at playhead
          <span className="kbd">Del</span> Delete selected
          <span className="kbd">Ctrl D</span> Duplicate
          <span className="kbd">Ctrl Z</span> Undo
          <span className="kbd">Ctrl Shift Z</span> Redo
          <span className="kbd">← →</span> Step one frame
          <span className="kbd">Shift ← →</span> Step one second
          <span className="kbd">Ctrl + −</span> Zoom timeline
          <span className="kbd">Ctrl A</span> Select all
        </div>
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
      cc.transform[prop] = setValue(cc.transform[prop], localT(cc, getPlayhead()), v);
    })(d);
  return (
    <div className="insp-section">
      <h4>
        Transform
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
      <SliderField label="Scale" value={valueAt(tr.scale, lt)} min={0.05} max={5} step={0.01} toDisplay={(v) => v * 100} fromDisplay={(v) => v / 100} suffix="%" apply={set('scale')} />
      <SliderField
        label="Position X"
        value={valueAt(tr.x, lt)}
        min={-1}
        max={1}
        step={0.001}
        toDisplay={(v) => v * p.width}
        fromDisplay={(v) => v / p.width}
        apply={set('x')}
      />
      <SliderField
        label="Position Y"
        value={valueAt(tr.y, lt)}
        min={-1}
        max={1}
        step={0.001}
        toDisplay={(v) => v * p.height}
        fromDisplay={(v) => v / p.height}
        apply={set('y')}
      />
      <SliderField label="Rotation" value={valueAt(tr.rotation, lt)} min={-360} max={360} step={1} suffix="°" apply={set('rotation')} />
      <SliderField label="Opacity" value={valueAt(tr.opacity, lt)} min={0} max={1} step={0.01} toDisplay={(v) => v * 100} fromDisplay={(v) => v / 100} suffix="%" apply={set('opacity')} />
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
  const lt = localT(c, t);
  const m = getMedia(c.mediaId);
  const noSound = c.kind === 'video' && m && (m.audioState === 'failed' || !m.asset.hasAudio);
  if (noSound) return <p className="muted" style={{ padding: '14px 0' }}>This clip has no sound.</p>;
  return (
    <>
      <div className="insp-section">
        <h4>Volume</h4>
        <SliderField
          label="Volume"
          value={valueAt(c.volume, lt)}
          min={0}
          max={5}
          step={0.01}
          toDisplay={(v) => v * 100}
          fromDisplay={(v) => v / 100}
          suffix="%"
          apply={(d, v) => withClip(c.id, (cc) => (cc.volume = setValue(cc.volume, localT(cc, getPlayhead()), v)))(d)}
        />
      </div>
      <div className="insp-section">
        <h4>Fade</h4>
        <SliderField label="Fade in" value={c.fadeIn} min={0} max={Math.min(10, c.duration)} step={0.1} decimals={1} suffix="s" apply={(d, v) => withClip(c.id, (cc) => (cc.fadeIn = v))(d)} />
        <SliderField label="Fade out" value={c.fadeOut} min={0} max={Math.min(10, c.duration)} step={0.1} decimals={1} suffix="s" apply={(d, v) => withClip(c.id, (cc) => (cc.fadeOut = v))(d)} />
      </div>
    </>
  );
}

function SpeedSection({ c }: { c: Clip }) {
  return (
    <div className="insp-section">
      <h4>
        Speed
        <button className="reset" onClick={() => edit((d) => void setSpeed(d, c.id, 1, mediaDuration))}>
          Reset
        </button>
      </h4>
      <SliderField
        label="Speed"
        value={Math.log2(c.speed)}
        min={Math.log2(0.1)}
        max={Math.log2(10)}
        step={0.01}
        decimals={2}
        suffix="×"
        toDisplay={(v) => 2 ** v}
        fromDisplay={(v) => Math.log2(Math.max(0.1, v))}
        apply={(d, v) => void setSpeed(d, c.id, Math.round(2 ** v * 100) / 100, mediaDuration)}
      />
      <p className="muted" style={{ fontSize: 12, margin: 0 }}>
        Length on the timeline: {c.duration.toFixed(1)}s. Speed curves arrive in feature step 10.
      </p>
    </div>
  );
}

function TextSection({ c }: { c: Clip }) {
  const s = c.text!;
  const setStyle = (patch: Partial<TextStyle>) =>
    edit(
      withClip(c.id, (cc) => {
        cc.text = { ...cc.text!, ...patch };
        if (patch.content !== undefined) cc.name = patch.content.split('\n')[0]!.slice(0, 40) || 'Text';
      }),
    );
  const [content, setContent] = useState(s.content);
  useEffect(() => setContent(s.content), [s.content, c.id]);
  return (
    <>
      <div className="insp-section">
        <h4>Text</h4>
        <textarea
          className="input"
          aria-label="Text"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          onBlur={() => content !== s.content && setStyle({ content })}
          style={{ marginTop: 8 }}
        />
        <Field label="Font">
          <select className="input" value={s.font} onChange={(e) => setStyle({ font: e.target.value })} style={{ fontFamily: `"${s.font}"` }}>
            {TEXT_FONTS.map((f) => (
              <option key={f} value={f} style={{ fontFamily: `"${f}"` }}>
                {f}
              </option>
            ))}
          </select>
        </Field>
        <SliderField label="Size" value={s.size} min={12} max={400} step={1} apply={(d, v) => withClip(c.id, (cc) => (cc.text = { ...cc.text!, size: v }))(d)} />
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
            <span style={{ width: 4 }} />
            {(['left', 'center', 'right'] as const).map((a) => (
              <button key={a} className={'icon-btn' + (s.align === a ? ' on' : '')} aria-label={`Align ${a}`} aria-pressed={s.align === a} onClick={() => setStyle({ align: a })}>
                <svg width="16" height="16" viewBox="0 0 16 16" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round">
                  <path d={a === 'left' ? 'M2 4h12M2 8h8M2 12h10' : a === 'center' ? 'M2 4h12M4 8h8M3 12h10' : 'M2 4h12M6 8h8M4 12h10'} />
                </svg>
              </button>
            ))}
          </div>
        </div>
        <ColorField label="Color" value={s.color} apply={(d, v) => withClip(c.id, (cc) => (cc.text = { ...cc.text!, color: v }))(d)} />
      </div>
      <div className="insp-section">
        <h4>Outline and shadow</h4>
        <SliderField label="Outline" value={s.strokeWidth} min={0} max={20} step={0.5} decimals={1} apply={(d, v) => withClip(c.id, (cc) => (cc.text = { ...cc.text!, strokeWidth: v }))(d)} />
        {s.strokeWidth > 0 && <ColorField label="Outline color" value={s.strokeColor} apply={(d, v) => withClip(c.id, (cc) => (cc.text = { ...cc.text!, strokeColor: v }))(d)} />}
        <div className="field">
          <span>Shadow</span>
          <div className="seg">
            <button className={s.shadow ? 'on' : ''} onClick={() => setStyle({ shadow: true })}>
              On
            </button>
            <button className={!s.shadow ? 'on' : ''} onClick={() => setStyle({ shadow: false })}>
              Off
            </button>
          </div>
        </div>
        <div className="field">
          <span>Background</span>
          <div className="seg">
            <button className={!s.background ? 'on' : ''} onClick={() => setStyle({ background: null })}>
              None
            </button>
            <button className={s.background ? 'on' : ''} onClick={() => setStyle({ background: s.background ?? 'rgba(0,0,0,0.6)' })}>
              Box
            </button>
          </div>
        </div>
        <p className="muted" style={{ fontSize: 12, margin: '4px 0 0' }}>
          Spacing, more effects and text animations arrive in feature steps 3 and 4.
        </p>
      </div>
    </>
  );
}

type TabDef = { id: string; label: string };

function tabsFor(c: Clip): TabDef[] {
  switch (c.kind) {
    case 'video':
      return [
        { id: 'video', label: 'Video' },
        { id: 'audio', label: 'Audio' },
        { id: 'speed', label: 'Speed' },
      ];
    case 'image':
      return [{ id: 'video', label: 'Picture' }];
    case 'color':
      return [{ id: 'video', label: 'Color' }];
    case 'text':
      return [
        { id: 'text', label: 'Text' },
        { id: 'video', label: 'Basic' },
      ];
    case 'audio':
      return [
        { id: 'audio', label: 'Audio' },
        { id: 'speed', label: 'Speed' },
      ];
  }
}

export function Inspector() {
  const selection = useEditor((s) => s.selection);
  const clip = useEditor((s) => (s.selection.length === 1 ? clipById(s.project, s.selection[0]!) : undefined));
  const tab = useEditor((s) => s.inspectorTab);
  const t = usePlayheadTick();

  let tabs: TabDef[] = [{ id: 'project', label: 'Project' }];
  if (clip) tabs = tabsFor(clip);
  else if (selection.length > 1) tabs = [{ id: 'multi', label: 'Selection' }];
  const active = tabs.find((x) => x.id === tab)?.id ?? tabs[0]!.id;

  return (
    <section className="panel" aria-label="Properties">
      <div className="insp-tabs" role="tablist">
        {tabs.map((x) => (
          <button key={x.id} role="tab" aria-selected={active === x.id} className={'insp-tab' + (active === x.id ? ' on' : '')} onClick={() => editor.set({ inspectorTab: x.id })}>
            {x.label}
          </button>
        ))}
      </div>
      <div className="insp-body">
        {!clip && selection.length === 0 && <ProjectPanel />}
        {!clip && selection.length > 1 && (
          <div className="insp-section">
            <p>{selection.length} clips selected.</p>
            <button className="btn" onClick={deleteSelection}>
              Delete them
            </button>
          </div>
        )}
        {clip && active === 'video' && (
          <>
            {clip.kind === 'color' && (
              <div className="insp-section">
                <h4>Color</h4>
                <ColorField label="Fill" value={clip.color ?? '#000000'} apply={(d, v) => withClip(clip.id, (cc) => (cc.color = v))(d)} />
              </div>
            )}
            <TransformSection c={clip} t={t} />
            {(clip.kind === 'image' || clip.kind === 'color' || clip.kind === 'text') && <DurationSection c={clip} />}
          </>
        )}
        {clip && active === 'text' && clip.text && <TextSection c={clip} />}
        {clip && active === 'audio' && <AudioSection c={clip} t={t} />}
        {clip && active === 'speed' && <SpeedSection c={clip} />}
      </div>
    </section>
  );
}
