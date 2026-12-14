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

void loadFonts();
void requestPersistence();
warmDownloads();

// A small handle for debugging in the browser console and for automated tests.
(window as unknown as { __clipora: unknown }).__clipora = { editor, app, getPlayhead, seek: (t: number) => player.seek(t) };

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
