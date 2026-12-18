import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  filterDrafts,
  lengthLabel,
  projectDuration,
  PROJECT_SORTS,
  trashDaysLeft,
  trashExpired,
  TRASH_DAYS,
  type DraftInfo,
  type ProjectSort,
} from '@clipora/core';
import * as db from '../storage/db';
import { duplicateProject, newProject, openProject, renameSavedProject } from '../state/actions';
import { toast } from '../state/editor';
import { IconMore, IconPlus, IconTrash } from './icons';
import { usePopup } from './controls';
import { confirmDialog, promptDialog } from './dialogs';
import { saveProjectFile } from '../state/projectFile';

const SORT_KEY = 'clipora.projectSort';

function ago(ts: number): string {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  return new Date(ts).toLocaleDateString();
}

type Row = DraftInfo & { rec: db.ProjectRecord };

function rowOf(r: db.ProjectRecord): Row {
  return {
    id: r.id,
    name: r.project.name,
    updatedAt: r.updatedAt,
    createdAt: r.project.createdAt ?? r.updatedAt,
    length: projectDuration(r.project),
    deletedAt: r.deletedAt,
    rec: r,
  };
}

/** The home screen's list of saved projects: search, sort, rename, pick several, and the Recently deleted bin. */
export function ProjectsSection() {
  const [all, setAll] = useState<Row[] | null>(null);
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState<ProjectSort>(() => {
    const v = localStorage.getItem(SORT_KEY) as ProjectSort | null;
    return PROJECT_SORTS.some((s) => s.id === v) ? v! : 'edited';
  });
  const [bin, setBin] = useState(false);
  const [picking, setPicking] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const close = useCallback(() => setMenu(null), []);
  const ref = usePopup(!!menu, close);

  const refresh = useCallback(async () => {
    try {
      const list = await db.listProjects();
      // Deleted projects whose 30 days are up are removed for good when the list is shown.
      const gone = trashExpired(list, Date.now());
      for (const r of gone) await db.deleteProject(r.id).catch(() => {});
      const ids = new Set(gone.map((r) => r.id));
      setAll(list.filter((r) => !ids.has(r.id)).map(rowOf));
    } catch {
      setAll([]);
    }
  }, []);
  useEffect(() => void refresh(), [refresh]);

  const live = useMemo(() => (all ?? []).filter((r) => r.deletedAt === undefined), [all]);
  const trashed = useMemo(() => (all ?? []).filter((r) => r.deletedAt !== undefined), [all]);
  const shown = useMemo(() => {
    if (bin) return [...trashed].sort((a, b) => (b.deletedAt ?? 0) - (a.deletedAt ?? 0)).filter((r) => filterDrafts([r], query, sort).length);
    return filterDrafts(live, query, sort);
  }, [bin, live, trashed, query, sort]);

  useEffect(() => {
    if (!picking && !bin) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || document.querySelector('.modal-back')) return;
      if (picking) {
        setPicking(false);
        setPicked(new Set());
      } else setBin(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [picking, bin]);

  const changeSort = (s: ProjectSort) => {
    setSort(s);
    localStorage.setItem(SORT_KEY, s);
  };

  const moveToBin = async (ids: string[]) => {
    const now = Date.now();
    for (const id of ids) await db.setProjectDeleted(id, now);
    await refresh();
    toast(ids.length === 1 ? 'Moved to Recently deleted' : `Moved ${ids.length} projects to Recently deleted`);
  };
  const restore = async (ids: string[]) => {
    for (const id of ids) await db.setProjectDeleted(id, null);
    await refresh();
    toast(ids.length === 1 ? 'Project restored' : `Restored ${ids.length} projects`);
  };
  const deleteForGood = async (ids: string[]) => {
    const one = ids.length === 1 ? all?.find((r) => r.id === ids[0]) : undefined;
    const ok = await confirmDialog({
      title: one ? `Delete "${one.name}" for good?` : `Delete ${ids.length} projects for good?`,
      body: "They and the files imported into them are removed from this browser. This can't be undone.",
      action: 'Delete for good',
      danger: true,
    });
    if (!ok) return;
    for (const id of ids) await db.deleteProject(id);
    await refresh();
    toast(ids.length === 1 ? 'Project deleted for good' : `Deleted ${ids.length} projects for good`);
  };
  const rename = async (id: string) => {
    const r = all?.find((x) => x.id === id);
    if (!r) return;
    const name = await promptDialog({ title: 'Rename project', label: 'Project name', value: r.name, action: 'Rename' });
    if (name === null || name.trim() === r.name) return;
    await renameSavedProject(id, name);
    await refresh();
  };

  const togglePick = (id: string) =>
    setPicked((s) => {
      const n = new Set(s);
      if (n.has(id)) n.delete(id);
      else n.add(id);
      return n;
    });
  const endPicking = () => {
    setPicking(false);
    setPicked(new Set());
  };
  const pickedIds = shown.filter((r) => picked.has(r.id)).map((r) => r.id);
  const list = bin ? trashed : live;

  return (
    <section className="projects-section" aria-label={bin ? 'Recently deleted' : 'Your projects'}>
      <div className="section-title projects-head">
        {bin ? (
          <div className="projects-title">
            <button className="btn ghost" onClick={() => (endPicking(), setBin(false))}>
              Back to projects
            </button>
            <h2>Recently deleted</h2>
            <span className="muted">Kept for {TRASH_DAYS} days, then removed for good</span>
          </div>
        ) : (
          <div className="projects-title">
            <h2>Your projects</h2>
            <span className="muted">Saved in this browser</span>
          </div>
        )}
        {list.length > 0 && (
          <div className="projects-tools">
            <input
              className="input"
              type="search"
              placeholder="Search"
              aria-label="Search projects"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
            />
            {!bin && (
              <select className="input" aria-label="Sort projects" value={sort} onChange={(e) => changeSort(e.target.value as ProjectSort)}>
                {PROJECT_SORTS.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.label}
                  </option>
                ))}
              </select>
            )}
            <button className={'btn' + (picking ? ' on' : '')} aria-pressed={picking} onClick={() => (picking ? endPicking() : setPicking(true))}>
              {picking ? 'Cancel' : 'Select'}
            </button>
          </div>
        )}
        {!bin && trashed.length > 0 && (
          <button className="btn ghost bin-link" onClick={() => (endPicking(), setQuery(''), setBin(true))}>
            <IconTrash size={14} /> Recently deleted ({trashed.length})
          </button>
        )}
      </div>

      {picking && (
        <div className="pick-bar" role="toolbar" aria-label="Selected projects">
          <span>{pickedIds.length ? `${pickedIds.length} selected` : 'Pick projects'}</span>
          <button className="btn ghost" onClick={() => setPicked(new Set(shown.map((r) => r.id)))} disabled={!shown.length}>
            Select all
          </button>
          <div className="grow" />
          {bin ? (
            <>
              <button className="btn" disabled={!pickedIds.length} onClick={() => void restore(pickedIds).then(endPicking)}>
                Restore
              </button>
              <button className="btn danger" disabled={!pickedIds.length} onClick={() => void deleteForGood(pickedIds).then(endPicking)}>
                Delete for good
              </button>
            </>
          ) : (
            <button className="btn danger" disabled={!pickedIds.length} onClick={() => void moveToBin(pickedIds).then(endPicking)}>
              Delete
            </button>
          )}
        </div>
      )}

      {all && !bin && live.length === 0 && (
        <div className="empty-projects">
          <p style={{ margin: '0 0 12px' }}>No projects yet. They save automatically as you edit.</p>
          <button className="btn primary" onClick={() => void newProject('16:9')}>
            <IconPlus size={16} /> New project
          </button>
        </div>
      )}
      {all && bin && trashed.length === 0 && <div className="empty-projects">Nothing here. Deleted projects wait here for {TRASH_DAYS} days.</div>}
      {list.length > 0 && shown.length === 0 && <div className="empty-projects">No projects match "{query.trim()}".</div>}

      <div className="projects">
        {shown.map((r) => {
          const on = picked.has(r.id);
          const act = () => (picking ? togglePick(r.id) : bin ? undefined : void openProject(r.id));
          return (
            <div
              key={r.id}
              className={'project-card' + (on ? ' picked' : '') + (bin ? ' in-bin' : '')}
              data-project={r.id}
              role="button"
              tabIndex={0}
              aria-pressed={picking ? on : undefined}
              aria-label={r.name}
              onClick={act}
              onKeyDown={(e) => (e.key === 'Enter' || (picking && e.key === ' ')) && (e.preventDefault(), act())}
            >
              <div className="project-thumb" style={{ backgroundImage: r.rec.thumb ? `url(${r.rec.thumb})` : undefined }}>
                {r.length > 0 && <span className="project-length">{lengthLabel(r.length)}</span>}
                {picking && <span className={'pick-dot' + (on ? ' on' : '')} aria-hidden="true" />}
              </div>
              <div className="project-meta">
                <b>{r.name}</b>
                <span>
                  {bin && r.deletedAt !== undefined
                    ? `${trashDaysLeft(r.deletedAt, Date.now())} days left`
                    : `${r.rec.project.ratio} · edited ${ago(r.updatedAt)}`}
                </span>
              </div>
              {!picking && (
                <button
                  className="icon-btn card-menu"
                  aria-label="Project options"
                  onClick={(e) => {
                    e.stopPropagation();
                    const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
                    // The menu opens below the button, or above it when there is no room below, and stays on screen.
                    const h = (bin ? 2 : 5) * 30 + 12;
                    const below = b.bottom + 4;
                    const y = below + h <= window.innerHeight - 8 ? below : Math.max(8, b.top - 4 - h);
                    setMenu({ id: r.id, x: Math.max(8, Math.min(b.right - 170, window.innerWidth - 178)), y });
                  }}
                >
                  <IconMore />
                </button>
              )}
            </div>
          );
        })}
      </div>

      {menu && (
        <div className="menu" ref={ref} style={{ left: menu.x, top: menu.y }} role="menu">
          {bin ? (
            <>
              <button role="menuitem" onClick={() => (close(), void restore([menu.id]))}>
                Restore
              </button>
              <button role="menuitem" className="danger" onClick={() => (close(), void deleteForGood([menu.id]))}>
                Delete for good
              </button>
            </>
          ) : (
            <>
              <button role="menuitem" onClick={() => (close(), void openProject(menu.id))}>
                Open
              </button>
              <button role="menuitem" onClick={() => (close(), void rename(menu.id))}>
                Rename
              </button>
              <button
                role="menuitem"
                onClick={async () => {
                  close();
                  await duplicateProject(menu.id);
                  await refresh();
                  toast('Project copied');
                }}
              >
                Make a copy
              </button>
              <button role="menuitem" onClick={() => (close(), void saveProjectFile(menu.id))}>
                Save project file
              </button>
              <button role="menuitem" className="danger" onClick={() => (close(), void moveToBin([menu.id]))}>
                Delete
              </button>
            </>
          )}
        </div>
      )}
    </section>
  );
}
