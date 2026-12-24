import { lazy, Suspense, useEffect } from 'react';
import { launchAsk, RATIO_LIST, type Ratio } from '@clipora/core';
import { InstallSteps, UpdateBar } from './InstallApp';
import { loadEditor } from './lazyEditor';
import { useEditor } from '../state/editor';
import { newProject, startSampleProject, useApp } from '../state/actions';
import { Home } from './Home';
import { ConfirmHost, PromptHost } from './dialogs';
import { ClipMenuHost, PasteAttributesHost } from './ClipMenu';
import { Guarded, SmallScreenNotice } from './Safety';

const Editor = lazy(() => loadEditor().then((m) => ({ default: m.Editor })));

function Opening() {
  return (
    <div className="busy" role="status" data-testid="opening-editor">
      <div className="spinner" /> Opening the editor…
    </div>
  );
}

function Toast() {
  const toast = useEditor((s) => s.toast);
  if (!toast) return null;
  return (
    <div className="toast" role="status" key={toast.id}>
      {toast.text}
    </div>
  );
}

function Busy() {
  const busy = useApp((s) => s.busy);
  if (!busy) return null;
  return (
    <div className="busy" role="status">
      <div className="spinner" /> {busy}…
    </div>
  );
}

export function App() {
  const screen = useApp((s) => s.screen);
  // The installed app's shortcuts (New Shorts video, Sample project) open it with ?new= or ?sample=1.
  useEffect(() => {
    const ask = launchAsk(location.search, RATIO_LIST);
    if (!ask) return;
    history.replaceState(null, '', location.pathname);
    if (ask.kind === 'new') void newProject(ask.ratio as Ratio);
    else void startSampleProject();
  }, []);
  return (
    <>
      <Guarded>
        {screen === 'home' ? (
          <Home />
        ) : (
          <Suspense fallback={<Opening />}>
            <Editor />
          </Suspense>
        )}
        <ClipMenuHost />
        <PasteAttributesHost />
      </Guarded>
      <Toast />
      <Busy />
      <ConfirmHost />
      <PromptHost />
      <SmallScreenNotice />
      <InstallSteps />
      <UpdateBar />
    </>
  );
}
