import { useEffect, useState } from 'react';
import { preloadEditor } from './lazyEditor';
import { BrowserNotice } from './Safety';
import { LegalLinks } from './LegalLinks';
import { RATIOS, type Ratio } from '@clipora/core';
import { app, loadSampleProject, newProject } from '../state/actions';
import { Logo, IconPackage, IconSparkle, IconUpload } from './icons';
import { openProjectFile } from '../state/projectFile';
import { RatioShape } from './controls';
import { ProjectsSection } from './Projects';
import { TemplatesSection } from './Templates';
import { OfflinePill } from './OfflinePanel';

const PICKS: [Ratio, string][] = [
  ['16:9', 'YouTube'],
  ['9:16', 'Shorts / Reels'],
  ['1:1', 'Square'],
  ['4:5', 'Feed'],
  ['21:9', 'Cinema'],
];

export function Home() {
  // Bumped to reload the projects list after a project file is opened into this browser.
  const [version, setVersion] = useState(0);
  const refresh = () => setVersion((v) => v + 1);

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

  useEffect(preloadEditor, []);
  return (
    <div className="home">
      <div className="home-top">
        <Logo />
        Clipora
        <OfflinePill />
      </div>
      <BrowserNotice />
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

        <ProjectsSection key={version} />
      </main>
      <footer className="home-legal" data-testid="home-legal">
        <span>Your media stays on this device.</span>
        <LegalLinks build />
      </footer>
    </div>
  );
}
