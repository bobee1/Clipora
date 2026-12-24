// node --test updates.test.cjs: the plain reasons a failed update check gives.
const test = require('node:test');
const assert = require('node:assert');
const Module = require('node:module');
// updates.cjs needs Electron only when it runs; a stand-in is enough for its helpers
const load = Module._load;
Module._load = (req, ...rest) => (req === 'electron' ? { app: {}, ipcMain: {} } : load(req, ...rest));
const { friendly } = require('./updates.cjs');
Module._load = load;

test('says why a check failed', () => {
  assert.equal(friendly(new Error('net::ERR_INTERNET_DISCONNECTED')), 'offline');
  assert.equal(friendly(new Error('getaddrinfo ENOTFOUND github.com')), 'offline');
  assert.equal(friendly(new Error('HttpError: 404 Not Found')), 'none-published');
  assert.equal(friendly(new Error('Unable to find latest version on GitHub')), 'none-published');
  assert.equal(friendly(new Error('sha512 checksum mismatch')), 'failed');
});
