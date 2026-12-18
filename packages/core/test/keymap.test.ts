import { describe, expect, it } from 'vitest';
import { applyKeyChanges, assignKeys, canonicalCombo, comboFromKey, comboProblem, conflictsFor, keymapChanges, sameCombo } from '../src/keymap';

const press = (key: string, code: string, m: Partial<{ ctrlKey: boolean; metaKey: boolean; altKey: boolean; shiftKey: boolean }> = {}) => ({
  key,
  code,
  ctrlKey: false,
  metaKey: false,
  altKey: false,
  shiftKey: false,
  ...m,
});

describe('keymap', () => {
  it('turns key presses into combos', () => {
    expect(comboFromKey(press('b', 'KeyB', { ctrlKey: true }))).toBe('Mod+B');
    expect(comboFromKey(press('B', 'KeyB', { metaKey: true, shiftKey: true }))).toBe('Mod+Shift+B');
    // Alt changes the letter on a Mac; the physical key is used.
    expect(comboFromKey(press('∫', 'KeyB', { altKey: true }))).toBe('Alt+B');
    expect(comboFromKey(press('Shift', 'ShiftLeft', { shiftKey: true }))).toBeNull();
    expect(comboFromKey(press('Control', 'ControlLeft', { ctrlKey: true }))).toBeNull();
    expect(comboFromKey(press(' ', 'Space'))).toBe('Space');
    expect(comboFromKey(press('ArrowLeft', 'ArrowLeft', { altKey: true }))).toBe('Alt+ArrowLeft');
    expect(comboFromKey(press('+', 'Equal', { ctrlKey: true, shiftKey: true }))).toBe('Mod+Shift+=');
    expect(comboFromKey(press('!', 'Digit1', { shiftKey: true }))).toBe('Shift+1');
    expect(comboFromKey(press('F5', 'F5'))).toBe('F5');
    expect(comboFromKey(press(',', 'Comma', { ctrlKey: true }))).toBe('Mod+,');
  });

  it('compares combos in any spelling', () => {
    expect(sameCombo('shift+mod+b', 'Mod+Shift+B')).toBe(true);
    expect(sameCombo('Mod+B', 'Mod+Shift+B')).toBe(false);
    expect(canonicalCombo('Mod++')).toBe('mod++');
    expect(comboProblem('Mod+W')).toBe('browser');
    expect(comboProblem('Escape')).toBe('reserved');
    expect(comboProblem('Alt+X')).toBeNull();
  });

  it('moves a key from one shortcut to another and keeps only changes', () => {
    const defaults = { split: ['Mod+B'], left: ['Q'], right: ['W'], redo: ['Mod+Shift+Z', 'Mod+Y'] };
    expect(conflictsFor(defaults, 'left', 'w')).toEqual(['right']);
    expect(conflictsFor(defaults, 'right', 'W')).toEqual([]);
    const m = assignKeys(defaults, 'left', ['W']);
    expect(m.left).toEqual(['W']);
    expect(m.right).toEqual([]);
    expect(keymapChanges(defaults, m)).toEqual({ left: ['W'], right: [] });
    const m2 = assignKeys(m, 'redo', ['Mod+Y']);
    expect(keymapChanges(defaults, m2)).toEqual({ left: ['W'], right: [], redo: ['Mod+Y'] });
    expect(keymapChanges(defaults, defaults)).toEqual({});
  });

  it('applies kept changes safely', () => {
    const defaults = { split: ['Mod+B'], freeze: ['Shift+F'], text: ['T'] };
    const m = applyKeyChanges(defaults, { split: ['T'], gone: ['X'], freeze: ['Mod+W', 7, 'Alt+F'] });
    expect(m).toEqual({ split: ['T'], freeze: ['Alt+F'], text: [] });
    expect(applyKeyChanges(defaults, 'junk')).toEqual(defaults);
    expect(applyKeyChanges(defaults, null)).toEqual(defaults);
  });
});
