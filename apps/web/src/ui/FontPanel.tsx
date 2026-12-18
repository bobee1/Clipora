/** The font picker for text: Clipora's own fonts, the person's own fonts, Add font and a list to remove them. */
import { useRef } from 'react';
import { TEXT_FONTS } from '../fonts';
import { importFonts, myFamilies, removeFamily, useMyFonts } from '../state/fontActions';
import { kitFonts, useBrand } from '../state/brandActions';

export const FONT_ACCEPT = '.ttf,.otf,.woff,.woff2,font/ttf,font/otf,font/woff,font/woff2';

export function FontField({ value, onChange }: { value: string; onChange: (family: string) => void }) {
  const fonts = useMyFonts((s) => s.fonts);
  const ready = useMyFonts((s) => s.ready);
  const families = myFamilies(fonts);
  const brandFonts = kitFonts(useBrand((s) => s.kit));
  const input = useRef<HTMLInputElement>(null);
  // Until your fonts have loaded, a font that isn't Clipora's isn't called missing.
  const known = !ready || TEXT_FONTS.includes(value) || families.includes(value);
  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    const fam = await importFonts([...files]);
    if (fam) onChange(fam);
    if (input.current) input.current.value = '';
  };
  return (
    <div className="field font-field" data-testid="font-field">
      <span>Font</span>
      <div className="font-row">
        <select className="input" aria-label="Font" value={value} onChange={(e) => onChange(e.target.value)} style={{ fontFamily: `"${value}", Inter` }}>
          {!known && (
            <option value={value} disabled>
              {value} (not on this device)
            </option>
          )}
          {brandFonts.length > 0 && (
            <optgroup label="Brand fonts">
              {brandFonts.map((f) => (
                <option key={'b-' + f} value={f} style={{ fontFamily: `"${f}"` }}>
                  {f}
                </option>
              ))}
            </optgroup>
          )}
          {families.length > 0 && (
            <optgroup label="Your fonts">
              {families.map((f) => (
                <option key={f} value={f} style={{ fontFamily: `"${f}"` }}>
                  {f}
                </option>
              ))}
            </optgroup>
          )}
          <optgroup label="Clipora fonts">
            {TEXT_FONTS.map((f) => (
              <option key={f} value={f} style={{ fontFamily: `"${f}"` }}>
                {f}
              </option>
            ))}
          </optgroup>
        </select>
        <button type="button" className="btn small" data-testid="font-add" title="Add a font from a .ttf, .otf, .woff or .woff2 file" onClick={() => input.current?.click()}>
          Add font
        </button>
        <input ref={input} type="file" accept={FONT_ACCEPT} multiple hidden data-testid="font-file" onChange={(e) => void pick(e.target.files)} />
      </div>
      {families.length > 0 && (
        <details className="my-fonts">
          <summary>Your fonts ({families.length})</summary>
          <ul>
            {families.map((f) => {
              const n = fonts.filter((x) => x.family === f).length;
              return (
                <li key={f}>
                  <span style={{ fontFamily: `"${f}"` }}>{f}</span>
                  <span className="muted">{n === 1 ? fonts.find((x) => x.family === f)!.style : `${n} styles`}</span>
                  <button type="button" className="btn small" aria-label={`Remove the font ${f}`} onClick={() => void removeFamily(f)}>
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        </details>
      )}
      {!known && <p className="kf-hint">This text's font isn't on this device. Add it with Add font, or pick another.</p>}
    </div>
  );
}
