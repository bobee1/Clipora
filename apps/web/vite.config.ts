import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { splitBigFiles } from './splitBigFiles';

// base './' so the build works from any folder (the private preview page serves it from its own path).
export default defineConfig({
  base: './',
  plugins: [react(), splitBigFiles()],
  build: {
    target: 'es2022',
    assetsInlineLimit: 0,
    chunkSizeWarningLimit: 1500,
  },
  server: { port: 5173 },
});
