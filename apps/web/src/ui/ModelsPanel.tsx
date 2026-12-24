import { useState } from 'react';
import { checkSummary, corsPolicy, normalizeModelsUrl } from '@clipora/core';
import { checkStorage, deployModelsUrl, setModelsUrl, useModelsUrl, type ToolCheck } from '../state/modelSource';
import { toast } from '../state/editor';

const MARK: Record<ToolCheck['result'], string> = { here: 'In your storage', missing: 'Not there yet: loads from Hugging Face', blocked: 'Can’t be read' };

/**
 * Settings > AI models (step 133): where the AI tools' models download from. By default Hugging Face; the person
 * can keep them in their own storage, such as a Cloudflare R2 bucket, and check what is there.
 */
export function ModelsSection() {
  const url = useModelsUrl();
  const [text, setText] = useState(url);
  const [why, setWhy] = useState<string | null>(null);
  const [checking, setChecking] = useState(false);
  const [results, setResults] = useState<ToolCheck[] | null>(null);
  const [showCors, setShowCors] = useState(false);
  const deploy = deployModelsUrl();
  const from = url ? `your storage at ${url}` : deploy ? `this site’s own storage at ${deploy}` : 'Hugging Face, the AI models’ own site';

  const check = async (target: string) => {
    setChecking(true);
    setResults(null);
    try {
      setResults(await checkStorage(target));
    } finally {
      setChecking(false);
    }
  };
  const use = async () => {
    const n = normalizeModelsUrl(text);
    if ('why' in n) {
      setWhy(n.why);
      return;
    }
    setWhy(null);
    setText(n.url);
    setModelsUrl(n.url);
    toast('The AI tools will load their models from your storage. Tools already open switch the next time Clipora opens.', 6000);
    await check(n.url);
  };

  return (
    <section className="pref-section models-section" aria-label="AI models">
      <h4>AI models</h4>
      <p className="pref-note" data-testid="models-from">
        The AI tools download their models the first time you use them. Models load from {from}.
      </p>
      <label className="models-field">
        <span className="pref-label">Your storage address</span>
        <input
          className="input"
          type="url"
          inputMode="url"
          placeholder="https://pub-…r2.dev/"
          aria-label="Your storage address"
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => e.key === 'Enter' && void use()}
          spellCheck={false}
          autoCapitalize="off"
        />
      </label>
      {why && (
        <p className="pref-note warn" role="alert">
          {why}
        </p>
      )}
      <div className="btn-row">
        <button className="btn" onClick={() => void use()} disabled={!text.trim() || text.trim() === url}>
          Use this storage
        </button>
        {url && (
          <button className="btn" onClick={() => void check(url)} disabled={checking}>
            {checking ? 'Checking…' : 'Check what’s there'}
          </button>
        )}
        {url && (
          <button
            className="btn"
            onClick={() => {
              setModelsUrl('');
              setText('');
              setResults(null);
              toast('The AI tools will load their models from Hugging Face again.');
            }}
          >
            Stop using it
          </button>
        )}
      </div>
      {checking && <p className="pref-note">Looking for each model in your storage…</p>}
      {results && (
        <div className="models-check" data-testid="models-check">
          <p className="pref-note">
            <b>{checkSummary(results.map((r) => (r.count ? (r.count[0] ? 'here' : r.result) : r.result)))}</b>
          </p>
          <ul>
            {results.map((r) => (
              <li key={r.tool} className={'mc-' + r.result}>
                <span>{r.tool}</span>
                <span>{r.count ? (r.result === 'blocked' ? MARK.blocked : `${r.count[0]} of ${r.count[1]} in your storage`) : MARK[r.result]}</span>
              </li>
            ))}
          </ul>
        </div>
      )}
      <button className="link-btn" onClick={() => setShowCors((v) => !v)} aria-expanded={showCors}>
        {showCors ? 'Hide' : 'Show'} the storage’s CORS policy
      </button>
      {showCors && (
        <>
          <p className="pref-note">Paste this into your bucket’s CORS policy, so this site can read the models:</p>
          <pre className="models-cors" data-testid="models-cors">
            {corsPolicy([location.origin])}
          </pre>
        </>
      )}
    </section>
  );
}
