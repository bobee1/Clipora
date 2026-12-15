import { useCallback, useEffect, useState } from 'react';
import { RATIOS, clipById, templateSlots, timecode, type Ratio } from '@clipora/core';
import * as db from '../storage/db';
import { TEMPLATES } from '../media/templates';
import { allMedia, type RuntimeMedia } from '../media/library';
import { useEditor, toast } from '../state/editor';
import { importFiles } from '../state/actions';
import {
  closeReplace,
  fillFromFiles,
  finishTemplateMode,
  goToSlot,
  openReplace,
  replaceClipMedia,
  startTemplate,
  useReplaceClip,
  startSavedTemplate,
} from '../state/templateActions';
import { confirmDialog } from './dialogs';
import { IconCheck, IconClose, IconTrash, IconUpload } from './icons';

function pickFiles(accept: string, multiple: boolean): Promise<File[]> {
  return new Promise((resolve) => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.multiple = multiple;
    inp.accept = accept;
    inp.onchange = () => resolve([...(inp.files ?? [])]);
    inp.click();
  });
}

/** The template's shape, drawn inside the card's preview. */
function Frame({ ratio, colors, n, thumb }: { ratio: Ratio; colors: [string, string]; n: number; thumb?: string }) {
  const [w, h] = RATIOS[ratio];
  const tall = w / h < 16 / 11;
  return (
    <div className="tpl-preview">
      <div
        className="tpl-frame"
        style={{
          aspectRatio: `${w} / ${h}`,
          height: tall ? '84%' : undefined,
          width: tall ? undefined : '78%',
          background: thumb ? `#000 center / cover no-repeat url(${thumb})` : `linear-gradient(135deg, ${colors[0]}, ${colors[1]})`,
        }}
      >
        <div className="tpl-dots">
          {Array.from({ length: Math.min(n, 6) }, (_, i) => (
            <span key={i}>{i + 1}</span>
          ))}
        </div>
      </div>
      <span className="tpl-ratio">{ratio}</span>
    </div>
  );
}

/** Templates on the home screen: Clipora's own, then the ones the user saved. */
export function TemplatesSection() {
  const [saved, setSaved] = useState<db.TemplateRecord[]>([]);
  const refresh = useCallback(() => {
    db.listTemplates()
      .then(setSaved)
      .catch(() => setSaved([]));
  }, []);
  useEffect(refresh, [refresh]);

  return (
    <>
      <div className="section-title">
        <h2>Templates</h2>
        <span className="muted">Put your own clips in the numbered spots</span>
      </div>
      <div className="tpl-grid">
        {TEMPLATES.map((t) => (
          <button key={t.id} className="tpl-card" data-template={t.id} aria-label={`Use template: ${t.name}`} onClick={() => void startTemplate(t)}>
            <Frame ratio={t.ratio} colors={t.colors} n={t.slots} />
            <span className="tpl-meta">
              <b>{t.name}</b>
              <span>{t.blurb}</span>
              <span className="tpl-count">
                {t.slots} clips · {t.ratio}
              </span>
            </span>
          </button>
        ))}
        {saved.map((r) => {
          const n = templateSlots(r.project).length;
          return (
            <div key={r.id} className="tpl-card saved" data-saved-template={r.id}>
              <button className="tpl-open" aria-label={`Use template: ${r.name}`} onClick={() => void startSavedTemplate(r.id)}>
                <Frame ratio={r.project.ratio} colors={['#34353c', '#16171b']} n={n} thumb={r.thumb} />
                <span className="tpl-meta">
                  <b>{r.name}</b>
                  <span>Your template</span>
                  <span className="tpl-count">
                    {n} clips · {r.project.ratio}
                  </span>
                </span>
              </button>
              <button
                className="icon-btn card-menu"
                aria-label={`Delete template ${r.name}`}
                title="Delete template"
                onClick={async () => {
                  const ok = await confirmDialog({
                    title: `Delete the template "${r.name}"?`,
                    body: 'Projects you already made from it stay. This can\'t be undone.',
                    action: 'Delete',
                    danger: true,
                  });
                  if (!ok) return;
                  await db.deleteTemplate(r.id);
                  refresh();
                  toast('Template deleted');
                }}
              >
                <IconTrash size={16} />
              </button>
            </div>
          );
        })}
      </div>
    </>
  );
}

/** Shown under the player while a project is a template being filled in: one chip per spot. */
export function TemplateBar() {
  const tpl = useEditor((s) => s.project.template);
  const project = useEditor((s) => s.project);
  const selection = useEditor((s) => s.selection);
  useEditor((s) => s.mediaVersion);
  if (!tpl) return null;
  const slots = templateSlots(project);
  const filled = slots.filter((s) => s.filled).length;
  return (
    <div className="tpl-bar" data-testid="template-bar" role="region" aria-label="Template spots">
      <div className="tpl-bar-head">
        <span>
          <b>{tpl.name}</b>
          <span className="muted" data-testid="template-progress">
            {' '}
            · {filled} of {slots.length} filled
          </span>
        </span>
        <span className="tpl-bar-actions">
          <button
            className="btn small"
            onClick={async () => {
              const files = await pickFiles('video/*,image/*', true);
              if (files.length) await fillFromFiles(files);
            }}
            title="Pick files; they go in the empty spots in order"
          >
            <IconUpload size={14} /> Fill from files
          </button>
          <button className="btn small primary" onClick={() => void finishTemplateMode()} title="Stop showing the spots and keep editing">
            <IconCheck size={14} /> Done
          </button>
        </span>
      </div>
      <div className="tpl-slots">
        {slots.map((s) => {
          const c = clipById(project, s.clipId);
          const m = allMedia().find((x) => x.asset.id === c?.mediaId);
          const on = selection.length === 1 && selection[0] === s.clipId;
          return (
            <button
              key={s.clipId}
              className={'tpl-slot' + (s.filled ? ' filled' : '') + (on ? ' on' : '')}
              aria-label={`Spot ${s.n}, ${s.duration.toFixed(1)} seconds${s.filled ? ', filled' : ', empty'}`}
              onClick={() => {
                if (on) openReplace(s.clipId);
                else goToSlot(s.clipId);
              }}
              onDoubleClick={() => openReplace(s.clipId)}
              title={on ? 'Replace this clip' : 'Go to this spot'}
            >
              <span className="tpl-slot-thumb" style={{ backgroundImage: m?.poster ? `url(${m.poster})` : undefined }}>
                {!s.filled && <i>{s.n}</i>}
              </span>
              <span className="tpl-slot-time">{s.duration.toFixed(1)}s</span>
              {on && <span className="tpl-slot-replace">Replace</span>}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function MediaPick({ m, onPick }: { m: RuntimeMedia; onPick: () => void }) {
  const a = m.asset;
  return (
    <button className="replace-item" onClick={onPick} aria-label={`Use ${a.name}`} title={a.name}>
      <span className="thumb" style={{ backgroundImage: m.poster ? `url(${m.poster})` : undefined }}>
        {a.kind === 'video' && <i>{timecode(a.duration, 30).slice(3, 8)}</i>}
      </span>
      <span className="replace-name">{a.name}</span>
    </button>
  );
}

/** Picks other media for a clip; timing, look and motion stay. */
export function ReplaceHost() {
  const clipId = useReplaceClip();
  const clip = useEditor((s) => (clipId ? clipById(s.project, clipId) : undefined));
  useEditor((s) => s.mediaVersion);
  if (!clipId || !clip) return null;
  const items = allMedia().filter((m) => (m.asset.kind === 'video' || m.asset.kind === 'image') && !m.asset.derived && m.asset.id !== clip.mediaId);
  const use = (id: string) => {
    if (replaceClipMedia(clipId, id)) closeReplace();
  };
  return (
    <div className="modal-back" onPointerDown={(e) => e.target === e.currentTarget && closeReplace()} onKeyDown={(e) => e.key === 'Escape' && closeReplace()}>
      <div className="modal replace-dialog" role="dialog" aria-labelledby="rp-title" style={{ width: 'min(560px, 94vw)' }}>
        <div className="modal-head">
          <h3 id="rp-title">Replace {clip.slot ? `spot ${clip.slot}` : 'clip'}</h3>
          <button className="icon-btn" aria-label="Close" onClick={closeReplace} autoFocus>
            <IconClose />
          </button>
        </div>
        <div className="modal-body">
          <p className="muted" style={{ margin: '0 0 10px', fontSize: 12 }}>
            The new picture keeps this clip's place, length, crop, filters and animations ({clip.duration.toFixed(1)}s).
          </p>
          <button
            className="btn primary"
            style={{ width: '100%', marginBottom: 12 }}
            onClick={async () => {
              const files = await pickFiles('video/*,image/*', false);
              if (!files.length) return;
              const [a] = await importFiles(files);
              if (a) use(a.id);
            }}
          >
            <IconUpload size={15} /> Upload a video or photo
          </button>
          {items.length ? (
            <div className="replace-grid" data-testid="replace-grid">
              {items.map((m) => (
                <MediaPick key={m.asset.id} m={m} onPick={() => use(m.asset.id)} />
              ))}
            </div>
          ) : (
            <p className="muted" style={{ margin: 0, fontSize: 12 }}>
              Your imported videos and photos show here.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
