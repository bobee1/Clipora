/**
 * Which editor layout fits a window. The computer layout puts media, preview and properties side by side over the
 * timeline and needs a window at least 900 by 560. Smaller windows (phones, small tablets, a narrow browser window)
 * get the phone layout: preview over the timeline, a row of tools along the bottom and tool panels that slide up.
 * A wide, short phone window (a phone on its side) puts the preview beside the timeline.
 */
export type ScreenLayout = 'computer' | 'phone' | 'phone-wide';
export type LayoutChoice = 'auto' | 'computer' | 'phone';

export const COMPUTER_MIN_W = 900;
export const COMPUTER_MIN_H = 560;
/** Below this even the phone layout can't fit its preview, timeline and tools. */
export const PHONE_MIN_W = 320;
export const PHONE_MIN_H = 300;

export const LAYOUT_CHOICES: { id: LayoutChoice; label: string }[] = [
  { id: 'auto', label: 'Automatic' },
  { id: 'computer', label: 'Computer' },
  { id: 'phone', label: 'Phone' },
];

/** A saved choice read back safely. */
export function normalizeLayoutChoice(v: unknown): LayoutChoice {
  return v === 'computer' || v === 'phone' ? v : 'auto';
}

/** Whether the phone layout should sit sideways: preview and timeline side by side. */
function wide(w: number, h: number): boolean {
  return w >= h * 1.3 && h < COMPUTER_MIN_H;
}

/** The layout for a window of w by h pixels, given the person's choice in Settings. */
export function screenLayout(w: number, h: number, choice: LayoutChoice = 'auto'): ScreenLayout {
  if (choice === 'computer') return 'computer';
  if (choice === 'auto' && w >= COMPUTER_MIN_W && h >= COMPUTER_MIN_H) return 'computer';
  return wide(w, h) ? 'phone-wide' : 'phone';
}

/** A window too small for any layout, which gets the "needs a bigger screen" notice. */
export function tooSmallForLayout(w: number, h: number, choice: LayoutChoice = 'auto'): boolean {
  if (screenLayout(w, h, choice) === 'computer') return w < COMPUTER_MIN_W || h < COMPUTER_MIN_H;
  return w < PHONE_MIN_W || h < PHONE_MIN_H;
}
