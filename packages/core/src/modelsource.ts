/**
 * Loading Clipora's AI models from the person's own storage (step 133), such as a Cloudflare R2 bucket, in place
 * of Hugging Face. The storage holds the models in the same folders as Hugging Face names them
 * (e.g. onnx-community/whisper-base_timestamped/config.json), which scripts/fetch-models.mjs makes.
 */

/**
 * A storage address cleaned up for use: https only (plain http only for this computer), no query or fragment, ending
 * in a slash. Anything else gives null, with the reason.
 */
export function normalizeModelsUrl(raw: string): { url: string } | { why: string } {
  const t = raw.trim();
  if (!t) return { why: 'Type the address of your storage, starting with https://' };
  let u: URL;
  try {
    u = new URL(t);
  } catch {
    return { why: 'That isn’t a web address. It should look like https://pub-1234.r2.dev/' };
  }
  const local = u.hostname === 'localhost' || u.hostname === '127.0.0.1';
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) return { why: 'The address has to start with https://, so the browser will load from it.' };
  if (u.username || u.password) return { why: 'Leave the user name and password out of the address; the storage has to be open to read.' };
  u.search = '';
  u.hash = '';
  const href = u.href.endsWith('/') ? u.href : u.href + '/';
  return { url: href };
}

export type ModelCheck = 'here' | 'missing' | 'blocked';

/** How a check of one model file at the storage ended, from the fetch's outcome. */
export function checkOutcome(r: { ok: boolean; status: number; text?: string } | 'error'): ModelCheck {
  if (r === 'error') return 'blocked';
  if (!r.ok) return 'missing';
  // a site that answers every path with its own page isn't holding the file
  if (r.text !== undefined && !r.text.trimStart().startsWith('{')) return 'missing';
  return 'here';
}

/** One line for the whole check: all there, some missing (they come from Hugging Face), or the storage unreadable. */
export function checkSummary(results: ModelCheck[]): string {
  const n = results.length;
  const here = results.filter((r) => r === 'here').length;
  if (results.length && results.every((r) => r === 'blocked'))
    return 'Clipora can’t read your storage. Check that public access is on and that its CORS policy allows this site.';
  if (here === n) return 'Every model is in your storage. Clipora loads them all from there.';
  if (here === 0) return 'None of the models are in your storage yet. Until they are, Clipora loads them from Hugging Face.';
  return `${here} of ${n} models are in your storage. The others load from Hugging Face until you add them.`;
}

/** The CORS policy to paste into the bucket's settings, allowing these sites to read the models. */
export function corsPolicy(origins: string[]): string {
  return JSON.stringify([{ AllowedOrigins: origins, AllowedMethods: ['GET', 'HEAD'], AllowedHeaders: ['*'], ExposeHeaders: ['Content-Length', 'ETag'], MaxAgeSeconds: 86400 }], null, 2);
}
