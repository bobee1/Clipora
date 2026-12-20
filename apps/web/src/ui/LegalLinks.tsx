import { BUILD } from './Safety';

/** Where the terms, privacy and licences pages are, beside the app (public/legal). */
export const LEGAL = {
  terms: 'legal/terms.html',
  voices: 'legal/terms.html#voices',
  privacy: 'legal/privacy.html',
  licences: 'legal/licences.html',
};

/** Links to the legal pages, opened in a new tab so nothing in the editor is lost. */
export function LegalLinks({ build = false }: { build?: boolean }) {
  return (
    <span className="legal-links">
      <a href={LEGAL.terms} target="_blank" rel="noopener">
        Terms of use
      </a>
      <a href={LEGAL.privacy} target="_blank" rel="noopener">
        Privacy
      </a>
      <a href={LEGAL.licences} target="_blank" rel="noopener">
        Licences
      </a>
      {build && <span className="legal-build">Build {BUILD}</span>}
    </span>
  );
}
