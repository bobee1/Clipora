// The only things the desktop app adds to the editor's page: its version and platform, and the .clipora files it
// is opened with. The page gets no other access to the computer.
const { contextBridge, ipcRenderer } = require('electron');

const waiting = [];
let handler = null;
ipcRenderer.on('clipora:open-file', (_e, file) => {
  if (!file || typeof file.name !== 'string' || !(file.bytes instanceof Uint8Array)) return;
  if (handler) handler(file.name, file.bytes);
  else waiting.push(file);
});

const info = ipcRenderer.sendSync('clipora:info') || {};
contextBridge.exposeInMainWorld('cliporaDesktop', {
  version: String(info.version || ''),
  platform: String(info.platform || ''),
  onOpenFile(fn) {
    if (typeof fn !== 'function') return;
    handler = fn;
    while (waiting.length) {
      const f = waiting.shift();
      fn(f.name, f.bytes);
    }
  },
});
