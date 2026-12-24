import { describe, expect, it } from 'vitest';
import { checkOutcome, checkSummary, corsPolicy, normalizeModelsUrl } from '../src/modelsource';

describe('models on your own storage', () => {
  it('cleans up a storage address', () => {
    expect(normalizeModelsUrl(' https://pub-12ab.r2.dev ')).toEqual({ url: 'https://pub-12ab.r2.dev/' });
    expect(normalizeModelsUrl('https://models.example.com/clipora?x=1#y')).toEqual({ url: 'https://models.example.com/clipora/' });
    expect(normalizeModelsUrl('http://localhost:8080/m')).toEqual({ url: 'http://localhost:8080/m/' });
  });
  it('turns down addresses the browser could not use', () => {
    expect('why' in normalizeModelsUrl('')).toBe(true);
    expect('why' in normalizeModelsUrl('pub-12ab.r2.dev')).toBe(true);
    expect('why' in normalizeModelsUrl('http://models.example.com/')).toBe(true);
    expect('why' in normalizeModelsUrl('https://me:pw@models.example.com/')).toBe(true);
    expect('why' in normalizeModelsUrl('ftp://models.example.com/')).toBe(true);
  });
  it('reads a check of one file', () => {
    expect(checkOutcome('error')).toBe('blocked');
    expect(checkOutcome({ ok: false, status: 404 })).toBe('missing');
    expect(checkOutcome({ ok: true, status: 200, text: '{"model_type":"whisper"}' })).toBe('here');
    expect(checkOutcome({ ok: true, status: 200, text: '<!doctype html>' })).toBe('missing');
    expect(checkOutcome({ ok: true, status: 200 })).toBe('here');
  });
  it('sums up the check', () => {
    expect(checkSummary(['here', 'here'])).toMatch(/Every model/);
    expect(checkSummary(['missing', 'missing'])).toMatch(/None of the models/);
    expect(checkSummary(['here', 'missing', 'missing'])).toMatch(/1 of 3/);
    expect(checkSummary(['blocked', 'blocked'])).toMatch(/can’t read your storage/);
  });
  it('writes the CORS policy for the bucket', () => {
    const p = JSON.parse(corsPolicy(['https://clipora-6ti.pages.dev']));
    expect(p[0].AllowedOrigins).toEqual(['https://clipora-6ti.pages.dev']);
    expect(p[0].AllowedMethods).toEqual(['GET', 'HEAD']);
  });
});
