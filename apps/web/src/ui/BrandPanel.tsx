/** Brand kit: the person's colours, fonts, logos and saved text styles, kept in this browser for every project. */
import { useEffect, useRef, useState } from 'react';
import { BRAND_MAX_COLORS, brandColor, LOGO_CORNERS, LOGO_SIZE_MAX, LOGO_SIZE_MIN, rgba, type BrandTextStyle, type LogoCorner } from '@clipora/core';
import { useEditor } from '../state/editor';
import {
  addBrandText,
  addKitColor,
  canSaveStyle,
  colorAction,
  importLogos,
  loadBrand,
  placeLogo,
  removeKitColor,
  removeLogo,
  removeStyle,
  saveSelectedStyle,
  setKitFont,
  setLogoLook,
  useBrand,
  applyKitColor,
  applyStyle,
} from '../state/brandActions';
import { TEXT_FONTS } from '../fonts';
import { myFamilies, useMyFonts } from '../state/fontActions';
import { PlainSlider } from './controls';
import { IconPlus, IconTrash, IconUpload } from './icons';

const CORNER_LABEL: Record<LogoCorner, string> = {
  'top-left': 'Top left',
  'top-right': 'Top right',
  'bottom-left': 'Bottom left',
  'bottom-right': 'Bottom right',
};

function KitFontSelect({ which, value }: { which: 'heading' | 'body'; value: string | null }) {
  const families = myFamilies(useMyFonts((s) => s.fonts));
  const label = which === 'heading' ? 'Heading font' : 'Body font';
  return (
    <label className="field brand-font">
      <span>{label}</span>
      <select className="input" aria-label={label} value={value ?? ''} style={value ? { fontFamily: `"${value}", Inter` } : undefined} onChange={(e) => setKitFont(which, e.target.value || null)}>
        <option value="">Not set</option>
        {value && !TEXT_FONTS.includes(value) && !families.includes(value) && <option value={value}>{value}</option>}
        {families.length > 0 && (
          <optgroup label="Your fonts">
            {families.map((f) => (
              <option key={f} value={f}>
                {f}
              </option>
            ))}
          </optgroup>
        )}
        <optgroup label="Clipora fonts">
          {TEXT_FONTS.map((f) => (
            <option key={f} value={f}>
              {f}
            </option>
          ))}
        </optgroup>
      </select>
    </label>
  );
}

function StyleChip({ s }: { s: BrandTextStyle }) {
  const st = s.style;
  const fill = st.fill && st.fill.stops.length > 1 ? `linear-gradient(${90 + st.fill.angle}deg, ${st.fill.stops.join(', ')})` : null;
  return (
    <div className="brand-style">
      <button className="brand-style-face" aria-label={`Use the style ${s.name}`} title={`${s.name}: click to use on the selected text, or to add a text with it`} onClick={() => applyStyle(s.id)}>
        <span
          style={{
            fontFamily: `"${st.font ?? 'Inter'}", Inter`,
            fontWeight: st.bold ? 700 : 400,
            fontStyle: st.italic ? 'italic' : 'normal',
            color: fill ? 'transparent' : st.color ?? '#fff',
            backgroundImage: fill ?? undefined,
            WebkitBackgroundClip: fill ? 'text' : undefined,
            backgroundClip: fill ? 'text' : undefined,
            WebkitTextStroke: st.strokeWidth ? `${Math.min(0.8, st.strokeWidth / 10)}px ${st.strokeColor}` : undefined,
            background: !fill && st.background ? rgba(st.background, st.bgOpacity ?? 1) : undefined,
            padding: st.background ? '1px 6px' : 0,
            borderRadius: 4,
          }}
        >
          {s.name}
        </span>
      </button>
      <button className="brand-x" aria-label={`Remove the style ${s.name} from the kit`} onClick={() => removeStyle(s.id)}>
        ×
      </button>
    </div>
  );
}

export function BrandTab() {
  useEffect(() => void loadBrand(), []);
  const kit = useBrand((s) => s.kit);
  const logos = useBrand((s) => s.logos);
  const ready = useBrand((s) => s.ready);
  // Which texts are selected decides what a colour or a style does.
  useEditor((s) => s.selection);
  useEditor((s) => s.project);
  const [hex, setHex] = useState('');
  const [styleName, setStyleName] = useState('');
  const logoInput = useRef<HTMLInputElement>(null);
  const action = colorAction();
  const addHex = () => {
    const c = brandColor(hex);
    if (!c) return;
    addKitColor(c);
    setHex('');
  };
  if (!ready) return <div className="asset-content muted">Opening your brand kit…</div>;
  return (
    <div className="asset-content brand-kit" data-testid="brand-kit">
      <p className="muted brand-note">Your brand kit stays in this browser and is ready in every project.</p>

      <div className="subhead">Colors</div>
      <div className="brand-colors">
        {kit.colors.map((c) => (
          <div key={c} className="brand-color">
            <button
              className="brand-swatch"
              style={{ background: c }}
              aria-label={action === 'add' ? `Add a ${c} color clip` : `Use ${c} on the selection`}
              title={c.toUpperCase()}
              onClick={() => applyKitColor(c)}
            />
            <button className="brand-x" aria-label={`Remove ${c} from the kit`} onClick={() => removeKitColor(c)}>
              ×
            </button>
          </div>
        ))}
        {kit.colors.length < BRAND_MAX_COLORS && (
          <label className="brand-swatch brand-add" title="Pick a colour to add">
            <IconPlus size={14} />
            <input type="color" aria-label="Pick a brand colour" data-testid="brand-color-input" onChange={(e) => addKitColor(e.target.value)} />
          </label>
        )}
      </div>
      <div className="brand-hex">
        <input className="input" aria-label="Brand colour code" placeholder="#1e90ff" value={hex} onChange={(e) => setHex(e.target.value)} onKeyDown={(e) => e.key === 'Enter' && addHex()} />
        <button className="btn small" disabled={!brandColor(hex)} onClick={addHex}>
          Add
        </button>
      </div>
      {kit.colors.length > 0 && (
        <p className="muted brand-hint">
          {action === 'text' ? 'Click a colour to use it on the selected text.' : action === 'clip' ? 'Click a colour to use it on the selected colour clip.' : 'Click a colour to add a colour clip. Select a text first to colour it. Your colours also show next to every colour picker.'}
        </p>
      )}

      <div className="subhead">Fonts</div>
      <KitFontSelect which="heading" value={kit.headingFont} />
      <KitFontSelect which="body" value={kit.bodyFont} />
      <div className="brand-row">
        <button className="btn small" onClick={() => addBrandText('heading')}>
          <IconPlus size={14} /> Add heading
        </button>
        <button className="btn small" onClick={() => addBrandText('body')}>
          <IconPlus size={14} /> Add body text
        </button>
      </div>

      <div className="subhead">Logos</div>
      <button className="btn" onClick={() => logoInput.current?.click()}>
        <IconUpload size={16} /> Add a logo
      </button>
      <input
        ref={logoInput}
        type="file"
        accept="image/png,image/jpeg,image/webp,image/svg+xml,.svg"
        multiple
        hidden
        data-testid="brand-logo-file"
        onChange={(e) => {
          const f = [...(e.target.files ?? [])];
          e.target.value = '';
          void importLogos(f);
        }}
      />
      {logos.length > 0 && (
        <>
          <div className="brand-logos">
            {logos.map((l) => (
              <div key={l.id} className="brand-logo">
                <button className="brand-logo-face" aria-label={`Put the logo ${l.name} on the video`} title={`${l.name}: click to put it in the corner for the whole video`} onClick={() => void placeLogo(l.id)}>
                  <img src={l.url} alt="" />
                </button>
                <button className="brand-x" aria-label={`Remove the logo ${l.name} from the kit`} onClick={() => void removeLogo(l.id)}>
                  <IconTrash size={12} />
                </button>
              </div>
            ))}
          </div>
          <div className="art-head">Where a logo goes</div>
          <div className="seg brand-corners" role="group" aria-label="Logo corner">
            {LOGO_CORNERS.map((c) => (
              <button key={c} className={kit.logoCorner === c ? 'on' : ''} aria-pressed={kit.logoCorner === c} onClick={() => setLogoLook({ corner: c })}>
                {CORNER_LABEL[c]}
              </button>
            ))}
          </div>
          <PlainSlider label="Logo size" value={kit.logoSize} min={LOGO_SIZE_MIN} max={LOGO_SIZE_MAX} step={0.01} show={(v) => `${Math.round(v * 100)}%`} set={(v) => setLogoLook({ size: v })} />
          <PlainSlider label="Logo opacity" value={kit.logoOpacity} min={0.1} max={1} step={0.05} show={(v) => `${Math.round(v * 100)}%`} set={(v) => setLogoLook({ opacity: v })} />
        </>
      )}

      <div className="subhead">Text styles</div>
      <div className="brand-hex">
        <input className="input" aria-label="Style name" placeholder="Name (optional)" value={styleName} maxLength={40} onChange={(e) => setStyleName(e.target.value)} />
        <button
          className="btn small"
          disabled={!canSaveStyle()}
          title={canSaveStyle() ? "Save the selected text's look" : 'Select a text on the timeline first'}
          onClick={() => {
            if (saveSelectedStyle(styleName)) setStyleName('');
          }}
        >
          Save style
        </button>
      </div>
      {kit.styles.length === 0 ? (
        <p className="muted brand-hint">Select a text you've styled and press Save style to keep its look for every project.</p>
      ) : (
        <div className="brand-styles">
          {kit.styles.map((s) => (
            <StyleChip key={s.id} s={s} />
          ))}
        </div>
      )}
    </div>
  );
}

