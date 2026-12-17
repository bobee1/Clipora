// Fonts are bundled with the app (SIL Open Font License, via Fontsource), latin subset only.
import inter_400 from '@fontsource/inter/files/inter-latin-400-normal.woff2?url';
import inter_500 from '@fontsource/inter/files/inter-latin-500-normal.woff2?url';
import inter_600 from '@fontsource/inter/files/inter-latin-600-normal.woff2?url';
import inter_700 from '@fontsource/inter/files/inter-latin-700-normal.woff2?url';
import inter_800 from '@fontsource/inter/files/inter-latin-800-normal.woff2?url';
import montserrat_400 from '@fontsource/montserrat/files/montserrat-latin-400-normal.woff2?url';
import montserrat_700 from '@fontsource/montserrat/files/montserrat-latin-700-normal.woff2?url';
import montserrat_800 from '@fontsource/montserrat/files/montserrat-latin-800-normal.woff2?url';
import poppins_400 from '@fontsource/poppins/files/poppins-latin-400-normal.woff2?url';
import poppins_600 from '@fontsource/poppins/files/poppins-latin-600-normal.woff2?url';
import poppins_700 from '@fontsource/poppins/files/poppins-latin-700-normal.woff2?url';
import oswald_400 from '@fontsource/oswald/files/oswald-latin-400-normal.woff2?url';
import oswald_700 from '@fontsource/oswald/files/oswald-latin-700-normal.woff2?url';
import playfair_display_400 from '@fontsource/playfair-display/files/playfair-display-latin-400-normal.woff2?url';
import playfair_display_700 from '@fontsource/playfair-display/files/playfair-display-latin-700-normal.woff2?url';
import bebas_neue_400 from '@fontsource/bebas-neue/files/bebas-neue-latin-400-normal.woff2?url';
import anton_400 from '@fontsource/anton/files/anton-latin-400-normal.woff2?url';
import archivo_black_400 from '@fontsource/archivo-black/files/archivo-black-latin-400-normal.woff2?url';
import pacifico_400 from '@fontsource/pacifico/files/pacifico-latin-400-normal.woff2?url';
import permanent_marker_400 from '@fontsource/permanent-marker/files/permanent-marker-latin-400-normal.woff2?url';
import dancing_script_400 from '@fontsource/dancing-script/files/dancing-script-latin-400-normal.woff2?url';
import dancing_script_700 from '@fontsource/dancing-script/files/dancing-script-latin-700-normal.woff2?url';
import caveat_400 from '@fontsource/caveat/files/caveat-latin-400-normal.woff2?url';
import caveat_700 from '@fontsource/caveat/files/caveat-latin-700-normal.woff2?url';
import jetbrains_mono_400 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-400-normal.woff2?url';
import jetbrains_mono_500 from '@fontsource/jetbrains-mono/files/jetbrains-mono-latin-500-normal.woff2?url';

const FACES: [string, number, string][] = [
  ['Inter', 400, inter_400],
  ['Inter', 500, inter_500],
  ['Inter', 600, inter_600],
  ['Inter', 700, inter_700],
  ['Inter', 800, inter_800],
  ['Montserrat', 400, montserrat_400],
  ['Montserrat', 700, montserrat_700],
  ['Montserrat', 800, montserrat_800],
  ['Poppins', 400, poppins_400],
  ['Poppins', 600, poppins_600],
  ['Poppins', 700, poppins_700],
  ['Oswald', 400, oswald_400],
  ['Oswald', 700, oswald_700],
  ['Playfair Display', 400, playfair_display_400],
  ['Playfair Display', 700, playfair_display_700],
  ['Bebas Neue', 400, bebas_neue_400],
  ['Anton', 400, anton_400],
  ['Archivo Black', 400, archivo_black_400],
  ['Pacifico', 400, pacifico_400],
  ['Permanent Marker', 400, permanent_marker_400],
  ['Dancing Script', 400, dancing_script_400],
  ['Dancing Script', 700, dancing_script_700],
  ['Caveat', 400, caveat_400],
  ['Caveat', 700, caveat_700],
  ['JetBrains Mono', 400, jetbrains_mono_400],
  ['JetBrains Mono', 500, jetbrains_mono_500],
];

/** Every family Clipora loads itself, so a person's own font never takes one of these names. */
export const BUNDLED_FAMILIES = [...new Set(FACES.map((f) => f[0]))];

/** Fonts offered for text. The UI itself uses Inter. */
export const TEXT_FONTS = ['Inter', 'Montserrat', 'Poppins', 'Oswald', 'Playfair Display', 'Bebas Neue', 'Anton', 'Archivo Black', 'Pacifico', 'Permanent Marker', 'Dancing Script', 'Caveat'];

let loaded: Promise<void> | null = null;

/** Registers every bundled face. Resolves when all have loaded (or failed), so canvas text uses the right font. */
export function loadFonts(): Promise<void> {
  if (loaded) return loaded;
  loaded = Promise.all(
    FACES.map(async ([family, weight, url]) => {
      try {
        const face = new FontFace(family, `url(${url}) format('woff2')`, { weight: String(weight), style: 'normal' });
        document.fonts.add(face);
        await face.load();
      } catch {
        /* a missing face falls back to the system font */
      }
    }),
  ).then(() => undefined);
  return loaded;
}
