import { describe, expect, it } from 'vitest';
import { buildZip, crc32, readZip, zipEntryOk } from '../src/zip';
import { MANIFEST_NAME, makeManifest, mediaFilePath, projectFileName, projectFontFamilies, projectMediaIds, readManifest } from '../src/projectfile';
import { createClip, createProject } from '../src/project';

const text = (b: Blob) => b.text();

describe('zip', () => {
  it('crc32 matches the standard check value', () => {
    expect(crc32(new TextEncoder().encode('123456789'))).toBe(0xcbf43926);
    const a = crc32(new TextEncoder().encode('12345'));
    expect(crc32(new TextEncoder().encode('6789'), a)).toBe(0xcbf43926);
  });
  for (const zip64 of [false, true]) {
    it(`packs and reads files back${zip64 ? ' with ZIP64 records' : ''}`, async () => {
      const big = new Uint8Array(70000).map((_, i) => (i * 31) & 255);
      const zip = await buildZip(
        [
          { name: 'clipora.json', data: '{"a":1}' },
          { name: 'media/v1.mp4', data: new Blob([big]) },
          { name: 'fonts/naïve.ttf', data: new Uint8Array([1, 2, 3]) },
          { name: 'empty.txt', data: '' },
        ],
        { zip64 },
      );
      const list = await readZip(zip);
      expect(list.map((e) => e.name)).toEqual(['clipora.json', 'media/v1.mp4', 'fonts/naïve.ttf', 'empty.txt']);
      expect(await text(list[0]!.blob)).toBe('{"a":1}');
      expect(new Uint8Array(await list[1]!.blob.arrayBuffer())).toEqual(big);
      expect(list[3]!.size).toBe(0);
      for (const e of list) expect(await zipEntryOk(e)).toBe(true);
    });
  }
  it('says plainly when a file is not a package or is cut short', async () => {
    await expect(readZip(new Blob(['hello there']))).rejects.toThrow(/isn’t a Clipora project file/);
    const zip = await buildZip([{ name: 'a', data: new Uint8Array(5000) }]);
    const bytes = new Uint8Array(await zip.arrayBuffer());
    // Keep the table of contents but drop part of the file before it.
    const cut = new Blob([bytes.subarray(0, 100), bytes.subarray(bytes.length - 200)]);
    await expect(readZip(cut)).rejects.toThrow();
    const damaged = new Uint8Array(bytes);
    damaged[40] = damaged[40]! ^ 0xff;
    const [e] = await readZip(new Blob([damaged]));
    expect(await zipEntryOk(e!)).toBe(false);
  });
});

describe('project files', () => {
  it('lists the media and fonts a project uses and names its file', () => {
    const p = createProject('Trip / day 1', '16:9');
    const asset = { id: 'm1', kind: 'video', name: 'beach.MOV', mime: 'video/quicktime', size: 1, duration: 4, width: 1920, height: 1080, hasAudio: true, createdAt: 0 } as const;
    p.clips.push({ ...createClip('video', { mediaId: 'm1', duration: 4 }), trackId: p.tracks[0]!.id });
    const t = createClip('text', { duration: 3 });
    t.text = { ...(t.text ?? ({} as never)), font: 'My Hand' };
    const inner = createClip('text', { duration: 3 });
    inner.text = { ...(inner.text ?? ({} as never)), font: 'Deep Font' };
    p.clips.push({ ...t, trackId: p.tracks[0]!.id }, { ...createClip('compound', { duration: 3 }), trackId: p.tracks[0]!.id, compound: { tracks: [], clips: [inner] } });
    expect(projectMediaIds(p)).toEqual(['m1']);
    expect(projectFontFamilies(p)).toEqual(expect.arrayContaining(['My Hand', 'Deep Font']));
    expect(mediaFilePath(asset)).toBe('media/m1.mov');
    expect(mediaFilePath({ ...asset, name: 'clip', mime: 'video/webm' })).toBe('media/m1.webm');
    expect(projectFileName('Trip / day 1')).toBe('Trip - day 1.clipora');
  });
  it('reads a table of contents, keeps only safe paths and reports what is missing', () => {
    const p = createProject('A', '9:16');
    const asset = { id: 'm1', kind: 'image', name: 'a.png', mime: 'image/png', size: 1, duration: 0, width: 10, height: 10, hasAudio: false, createdAt: 0 } as const;
    const raw = JSON.parse(
      JSON.stringify(
        makeManifest(
          p,
          [
            { asset, file: 'media/m1.png' },
            { asset: { ...asset, id: 'm2', name: 'gone.png' }, file: 'media/m2.png' },
            { asset: { ...asset, id: 'm3' }, file: '../../etc/passwd' },
          ],
          [{ id: 'f', family: 'X', style: 'Bold', weight: 700, italic: false, fileName: 'x.ttf', file: 'fonts/f.ttf' }],
          [
            { kind: 'matte', mediaId: 'm1', meta: { w: 1 }, file: 'extras/m1.matte' },
            { kind: 'bodies', mediaId: 'm1', meta: { video: false, frames: [] } },
          ],
        ),
      ),
    );
    const r = readManifest(raw, new Set([MANIFEST_NAME, 'media/m1.png', 'fonts/f.ttf', 'extras/m1.matte', '../../etc/passwd']));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.manifest.media.map((m) => m.asset.id)).toEqual(['m1']);
    expect(r.missing).toEqual(['gone.png']);
    expect(r.manifest.fonts[0]!.weight).toBe(700);
    expect(r.manifest.extras.map((x) => x.kind)).toEqual(['matte', 'bodies']);
    expect(r.manifest.project.ratio).toBe('9:16');
    expect(readManifest({ format: 'other' }, new Set()).ok).toBe(false);
    const newer = readManifest({ ...raw, version: 99 }, new Set());
    expect(!newer.ok && newer.why).toMatch(/newer Clipora/);
  });
});
