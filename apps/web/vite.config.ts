import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { splitBigFiles } from './splitBigFiles';
import { offlineFiles } from './offlineFiles';
import { execFileSync } from 'node:child_process';

// The commit and date this build was made from, shown on the crash screen; "dev" outside git.
function buildId(): string {
  try {
    const hash = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { encoding: 'utf8' }).trim();
    return `${hash} ${new Date().toISOString().slice(0, 10)}`;
  } catch {
    return 'dev';
  }
}

// base './' so the build works from any folder (the private preview page serves it from its own path).
const BUILD = process.env.CLIPORA_BUILD || buildId();

export default defineConfig({
  base: './',
  plugins: [react(), splitBigFiles(), offlineFiles(BUILD)],
  define: { __CLIPORA_BUILD__: JSON.stringify(BUILD) },
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
    rollupOptions: {
      output: {
        // Libraries that rarely change get files of their own, so an update to Clipora doesn't make visitors
        // download them again.
        manualChunks(id) {
          if (/node_modules\/(react|react-dom|scheduler)\//.test(id)) return 'react';
          if (id.includes('node_modules/mediabunny/')) return 'mediabunny';
          return undefined;
        },
      },
    },
  },
  server: { port: 5173 },
});
