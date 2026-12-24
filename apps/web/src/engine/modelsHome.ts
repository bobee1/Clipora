/**
 * Where Clipora's AI model files live. By default a models folder beside the app (filled by
 * scripts/fetch-models.mjs when Clipora is deployed); a deploy can point VITE_MODELS_URL at another address, such as
 * a storage bucket, when its host can't serve large files, and a person can set their own storage address in
 * Settings > AI models (step 133), which the page hands to each AI worker on the end of `base` as #models=<address>.
 * Hugging Face is the fallback when a file isn't there.
 */
export function modelsHome(base: string): string {
  const hash = base.indexOf('#models=');
  if (hash >= 0) {
    const own = decodeURIComponent(base.slice(hash + 8));
    if (/^https:\/\//.test(own) || /^http:\/\/(localhost|127\.0\.0\.1)(:|\/)/.test(own)) return own.endsWith('/') ? own : own + '/';
  }
  const set = (import.meta.env?.VITE_MODELS_URL as string | undefined)?.trim();
  if (set) return new URL(set.endsWith('/') ? set : set + '/', base).href;
  return new URL('models/', base).href;
}

type HubEnv = {
  allowLocalModels: boolean;
  allowRemoteModels: boolean;
  remoteHost: string;
  remotePathTemplate: string;
};
const HUB_HOST = 'https://huggingface.co/';
const HUB_PATH = '{model}/resolve/{revision}/';
const found = new Map<string, Promise<boolean>>();

/** True when this deploy's models folder has the model (a real file, not a page served for a missing path). */
export function hasOwnModel(base: string, repo: string): Promise<boolean> {
  const url = new URL(`${repo}/config.json`, modelsHome(base)).href;
  let p = found.get(url);
  if (!p) {
    p = fetch(url, { cache: 'no-store' })
      .then(async (r) => {
        if (!r.ok) return false;
        const text = await r.text();
        return text.trimStart().startsWith('{');
      })
      .catch(() => false);
    found.set(url, p);
  }
  return p;
}

/**
 * Points Transformers.js at where a model's files are: this deploy's models folder when it holds the model, otherwise
 * Hugging Face. The models folder is used as the library's "remote" host (rather than its local path), because the
 * library checks some files' existence only on the remote host; this way every file of the model comes from one place.
 */
export async function pointAtModels(env: HubEnv, base: string, repo: string): Promise<boolean> {
  const own = await hasOwnModel(base, repo);
  env.allowLocalModels = false;
  env.allowRemoteModels = true;
  env.remoteHost = own ? modelsHome(base) : HUB_HOST;
  env.remotePathTemplate = own ? '{model}/' : HUB_PATH;
  return own;
}
