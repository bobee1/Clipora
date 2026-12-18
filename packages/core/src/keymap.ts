/**
 * Keyboard map helpers: turning a key press into a combo like "Mod+Shift+B", comparing combos,
 * and keeping a person's own keys as changes on top of the built-in map.
 */

export type Keymap = Record<string, string[]>;

export interface KeyPress {
  key: string;
  code: string;
  ctrlKey: boolean;
  metaKey: boolean;
  altKey: boolean;
  shiftKey: boolean;
}

const CODE_KEYS: Record<string, string> = {
  Equal: '=',
  Minus: '-',
  Slash: '/',
  Comma: ',',
  Period: '.',
  BracketLeft: '[',
  BracketRight: ']',
  Semicolon: ';',
  Quote: "'",
  Backquote: '`',
  Backslash: '\\',
  Space: 'Space',
};
const NAMED = new Set([
  'ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Delete', 'Backspace', 'Home', 'End', 'PageUp', 'PageDown',
  'Enter', 'Insert', 'Escape', 'Tab',
]);
const MODIFIERS = new Set(['Control', 'Meta', 'Alt', 'Shift', 'AltGraph', 'CapsLock', 'OS', 'Fn', 'Hyper', 'Super']);

/** The combo a key press makes, or null while only modifier keys are down or for a key that can't be a shortcut. */
export function comboFromKey(e: KeyPress): string | null {
  if (MODIFIERS.has(e.key)) return null;
  let key: string | null = null;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else if (/^Numpad\d$/.test(e.code)) key = e.code.slice(6);
  else if (CODE_KEYS[e.code]) key = CODE_KEYS[e.code]!;
  else if (/^F([1-9]|1[0-2])$/.test(e.key)) key = e.key;
  else if (NAMED.has(e.key)) key = e.key;
  else if (e.key === ' ') key = 'Space';
  else if (e.key.length === 1 && e.key !== '+') key = e.key.toUpperCase();
  if (!key) return null;
  const parts: string[] = [];
  if (e.ctrlKey || e.metaKey) parts.push('Mod');
  if (e.altKey) parts.push('Alt');
  if (e.shiftKey) parts.push('Shift');
  parts.push(key);
  return parts.join('+');
}

/** A combo in one spelling, so "shift+mod+b" and "Mod+Shift+B" compare equal. */
export function canonicalCombo(combo: string): string {
  const parts = combo === 'Mod++' || combo.endsWith('++') ? [...combo.slice(0, -2).split('+').filter(Boolean), '+'] : combo.split('+');
  const key = parts.pop() ?? '';
  const mods = new Set(parts.map((m) => m.toLowerCase()));
  const out: string[] = [];
  if (mods.has('mod')) out.push('mod');
  if (mods.has('alt')) out.push('alt');
  if (mods.has('shift')) out.push('shift');
  out.push(key.toLowerCase());
  return out.join('+');
}

export const sameCombo = (a: string, b: string) => canonicalCombo(a) === canonicalCombo(b);

/** Combos the browser keeps for itself (closing a tab, a new window…), so a page never sees them. */
export const BROWSER_KEYS = ['Mod+W', 'Mod+T', 'Mod+N', 'Mod+Q', 'Mod+Shift+T', 'Mod+Shift+N', 'Mod+Shift+W', 'Mod+Tab', 'Mod+Shift+Tab'];

/** Why a combo can't be used, or null if it can. */
export function comboProblem(combo: string): string | null {
  const c = canonicalCombo(combo);
  if (BROWSER_KEYS.some((b) => canonicalCombo(b) === c)) return 'browser';
  if (c === 'escape' || c === 'tab' || c === 'shift+tab') return 'reserved';
  return null;
}

/** The other shortcuts that already use this combo. */
export function conflictsFor(map: Keymap, id: string, combo: string): string[] {
  return Object.keys(map).filter((other) => other !== id && (map[other] ?? []).some((k) => sameCombo(k, combo)));
}

/** The map with `id` on `keys`, taking each of those combos off any other shortcut that had it. */
export function assignKeys(map: Keymap, id: string, keys: string[]): Keymap {
  const out: Keymap = {};
  for (const [other, ks] of Object.entries(map)) out[other] = other === id ? [...keys] : ks.filter((k) => !keys.some((n) => sameCombo(n, k)));
  if (!(id in out)) out[id] = [...keys];
  return out;
}

const sameList = (a: string[], b: string[]) => a.length === b.length && a.every((k, i) => sameCombo(k, b[i]!));

/** Only the shortcuts whose keys differ from the built-in ones, to keep. */
export function keymapChanges(defaults: Keymap, map: Keymap): Keymap {
  const out: Keymap = {};
  for (const id of Object.keys(defaults)) {
    const now = map[id] ?? defaults[id]!;
    if (!sameList(now, defaults[id]!)) out[id] = [...now];
  }
  return out;
}

/**
 * The built-in map with kept changes on top. Changes for unknown shortcuts or with bad combos are dropped, and a
 * built-in key that a change took for another shortcut is taken off its old one, so no combo runs two things.
 */
export function applyKeyChanges(defaults: Keymap, changes: unknown): Keymap {
  let map: Keymap = {};
  for (const [id, ks] of Object.entries(defaults)) map[id] = [...ks];
  if (!changes || typeof changes !== 'object') return map;
  for (const [id, ks] of Object.entries(changes as Record<string, unknown>)) {
    if (!(id in defaults) || !Array.isArray(ks)) continue;
    const keys = ks.filter((k): k is string => typeof k === 'string' && k.length > 0 && k.length < 40 && !comboProblem(k)).slice(0, 4);
    map = assignKeys(map, id, keys);
  }
  return map;
}
