import { useCallback, useEffect, useState } from 'react';
import { RATIOS, type Ratio } from '@clipora/core';
import * as db from '../storage/db';
import { app, duplicateProject, loadSampleProject, newProject, openProject } from '../state/actions';
import { toast } from '../state/editor';
import { Logo, IconMore, IconPackage, IconPlus, IconSparkle, IconUpload } from './icons';
import { openProjectFile, saveProjectFile } from '../state/projectFile';
import { RatioShape, usePopup } from './controls';
import { confirmDialog } from './dialogs';
import { TemplatesSection } from './Templates';

const PICKS: [Ratio, string][] = [
  ['16:9', 'YouTube'],
  ['9:16', 'Shorts / Reels'],
  ['1:1', 'Square'],
  ['4:5', 'Feed'],
  ['21:9', 'Cinema'],
];

function ago(ts: number): string {
  const s = (Date.now() - ts) / 1000;
  if (s < 60) return 'just now';
  if (s < 3600) return Math.floor(s / 60) + ' min ago';
  if (s < 86400) return Math.floor(s / 3600) + ' h ago';
  return new Date(ts).toLocaleDateString();
}

export function Home() {
  const [list, setList] = useState<db.ProjectRecord[] | null>(null);
  const [menu, setMenu] = useState<{ id: string; x: number; y: number } | null>(null);
  const close = useCallback(() => setMenu(null), []);
  const ref = usePopup(!!menu, close);

  const refresh = useCallback(() => {
    db.listProjects()
      .then(setList)
      .catch(() => setList([]));
  }, []);
  useEffect(refresh, [refresh]);

  const startSample = async () => {
    // show the wait at once: the new project is saved before the sample clips start
    app.set({ busy: 'Making sample clips on this device' });
    try {
      await newProject('16:9');
    } catch (e) {
      app.set({ busy: null });
      throw e;
    }
    await loadSampleProject();
  };

  const startWithFiles = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.multiple = true;
    inp.accept = 'video/*,image/*,audio/*';
    inp.onchange = async () => {
      const files = [...(inp.files ?? [])];
      if (!files.length) return;
      await newProject('16:9');
      const { importFiles } = await import('../state/actions');
      await importFiles(files, { addToTimeline: true });
    };
    inp.click();
  };

  const openFile = () => {
    const inp = document.createElement('input');
    inp.type = 'file';
    inp.accept = '.clipora,.zip,application/zip';
    inp.onchange = async () => {
      const f = inp.files?.[0];
      if (!f) return;
      if ((await openProjectFile(f)) === null) refresh();
    };
    inp.click();
  };

  return (
    <div className="home">
      <div className="home-top">
        <Logo />
        Clipora
      </div>
      <main className="home-main">
        <div className="hero">
          <div className="create-card">
            <div>
              <h1>Create a new video</h1>
              <p>Pick a shape to start. You can change it any time.</p>
            </div>
            <div className="ratio-picks">
              {PICKS.map(([r, label]) => (
                <button key={r} className="ratio-pick" onClick={() => void newProject(r)}>
                  <RatioShape w={RATIOS[r][0]} h={RATIOS[r][1]} size={26} />
                  <span>
                    <b style={{ color: 'var(--text)' }}>{r}</b> {label}
                  </span>
                </button>
              ))}
            </div>
          </div>
          <div className="side-cards">
            <button className="side-card" onClick={startWithFiles}>
              <span className="side-icon">
                <IconUpload size={20} />
              </span>
              <span>
                <b>Start from your files</b>
                <span>Import video, photos and music straight onto a new timeline.</span>
              </span>
            </button>
            <button className="side-card" onClick={openFile}>
              <span className="side-icon">
                <IconPackage size={20} />
              </span>
              <span>
                <b>Open a project file</b>
                <span>A .clipora file saved from Clipora on this or another computer.</span>
              </span>
            </button>
            <button className="side-card" onClick={() => void startSample()}>
              <span className="side-icon">
                <IconSparkle size={20} />
              </span>
              <span>
                <b>Open a sample project</b>
                <span>Three clips, a title and music, made on this device to try the editor.</span>
              </span>
            </button>
          </div>
        </div>

        <TemplatesSection />

        <div className="section-title" style={{ marginTop: 36 }}>
          <h2>Your projects</h2>
          <span className="muted">Saved in this browser</span>
        </div>
        {list && list.length === 0 && (
          <div className="empty-projects">
            <p style={{ margin: '0 0 12px' }}>No projects yet. They save automatically as you edit.</p>
            <button className="btn primary" onClick={() => void newProject('16:9')}>
              <IconPlus size={16} /> New project
            </button>
          </div>
        )}
        <div className="projects">
          {list?.map((r) => (
            <div
              key={r.id}
              className="project-card"
              role="button"
              tabIndex={0}
              onClick={() => void openProject(r.id)}
              onKeyDown={(e) => e.key === 'Enter' && void openProject(r.id)}
            >
              <div className="project-thumb" style={{ backgroundImage: r.thumb ? `url(${r.thumb})` : undefined }} />
              <div className="project-meta">
                <b>{r.project.name}</b>
                <span>
                  {r.project.ratio} · edited {ago(r.updatedAt)}
                </span>
              </div>
              <button
                className="icon-btn card-menu"
                aria-label="Project options"
                onClick={(e) => {
                  e.stopPropagation();
                  const b = (e.currentTarget as HTMLElement).getBoundingClientRect();
                  setMenu({ id: r.id, x: b.right - 170, y: b.bottom + 4 });
                }}
              >
                <IconMore />
              </button>
            </div>
          ))}
        </div>
      </main>
      {menu && (
        <div className="menu" ref={ref} style={{ left: menu.x, top: menu.y }}>
          <button onClick={() => (close(), void openProject(menu.id))}>Open</button>
          <button
            onClick={async () => {
              close();
              await duplicateProject(menu.id);
              refresh();
              toast('Project copied');
            }}
          >
            Make a copy
          </button>
          <button onClick={() => (close(), void saveProjectFile(menu.id))}>Save project file</button>
          <button
            className="danger"
            onClick={async () => {
              const rec = list?.find((x) => x.id === menu.id);
              close();
              const ok = await confirmDialog({
                title: `Delete "${rec?.project.name ?? 'this project'}"?`,
                body: 'The project and its imported files are removed from this browser. This can\'t be undone.',
                action: 'Delete',
                danger: true,
              });
              if (!ok) return;
              await db.deleteProject(menu.id);
              refresh();
              toast('Project deleted');
            }}
          >
            Delete
          </button>
        </div>
      )}
    </div>
  );
}
