import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './styles.css';
import { App } from './ui/App';
import { loadFonts } from './fonts';
import { requestPersistence } from './storage/db';
import { warmDownloads } from './platform/downloads';
import { editor, getPlayhead } from './state/editor';
import { app } from './state/actions';
import { player } from './engine/player';
import { mixProjectAudio } from './export/encode';

void loadFonts();
void requestPersistence();
warmDownloads();

// A small handle for debugging in the browser console and for automated tests.
(window as unknown as { __clipora: unknown }).__clipora = {
  editor,
  app,
  getPlayhead,
  seek: (t: number) => player.seek(t),
  player,
  /** The mixed sound of the project, or of the listed clips only, from `from` to `to` seconds. */
  mix: (from: number, to: number, only?: string[]) => {
    const p = editor.get().project;
    return mixProjectAudio(only ? { ...p, clips: p.clips.filter((c) => only.includes(c.id)) } : p, from, to);
  },
};

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
