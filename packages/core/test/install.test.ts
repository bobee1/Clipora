import { describe, expect, it } from 'vitest';
import { installGuide, installWhere, launchAsk } from '../src/install';

const UA = {
  iphone: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Mobile/15E148 Safari/604.1',
  iphoneChrome: 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_4 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/120.0 Mobile/15E148 Safari/604.1',
  ipad: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  macSafari: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.4 Safari/605.1.15',
  macChrome: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36',
  androidFirefox: 'Mozilla/5.0 (Android 14; Mobile; rv:121.0) Gecko/121.0 Firefox/121.0',
  winFirefox: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64; rv:121.0) Gecko/20100101 Firefox/121.0',
  winEdge: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0 Safari/537.36 Edg/120.0',
};

describe('installing as an app', () => {
  it('tells browsers apart', () => {
    expect(installWhere(UA.iphone)).toBe('ios-safari');
    expect(installWhere(UA.iphoneChrome)).toBe('ios-other');
    expect(installWhere(UA.ipad, 5)).toBe('ios-safari');
    expect(installWhere(UA.macSafari, 0)).toBe('mac-safari');
    expect(installWhere(UA.macChrome)).toBe('desktop');
    expect(installWhere(UA.androidFirefox)).toBe('android');
    expect(installWhere(UA.winFirefox)).toBe('firefox-desktop');
    expect(installWhere(UA.winEdge)).toBe('desktop');
  });
  it('says installed when running as the app, and uses the browser prompt when there is one', () => {
    expect(installGuide({ ua: UA.winEdge, standalone: true, canPrompt: true }).state).toBe('installed');
    expect(installGuide({ ua: UA.winEdge, standalone: false, canPrompt: true }).state).toBe('prompt');
  });
  it('gives steps where there is no prompt', () => {
    const g = installGuide({ ua: UA.iphone, standalone: false, canPrompt: false });
    expect(g.state === 'steps' && g.steps.some((s) => /Add to Home Screen/.test(s))).toBe(true);
    const m = installGuide({ ua: UA.macSafari, standalone: false, canPrompt: false });
    expect(m.state === 'steps' && m.steps.some((s) => /Add to Dock/.test(s))).toBe(true);
  });
  it('says Firefox on a computer cannot install', () => {
    const g = installGuide({ ua: UA.winFirefox, standalone: false, canPrompt: false });
    expect(g.state).toBe('unsupported');
  });
  it('reads start-up requests from shortcuts', () => {
    const R = ['16:9', '9:16', '1:1'];
    expect(launchAsk('?new=9:16', R)).toEqual({ kind: 'new', ratio: '9:16' });
    expect(launchAsk('?new=3:2', R)).toBe(null);
    expect(launchAsk('?sample=1', R)).toEqual({ kind: 'sample' });
    expect(launchAsk('', R)).toBe(null);
  });
});
