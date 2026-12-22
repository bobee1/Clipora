import { normalizeLayoutChoice, screenLayout, tooSmallForLayout, type LayoutChoice, type ScreenLayout } from '@clipora/core';
import { createStore, useStore } from './createStore';

/** The window's size and the person's layout choice (Settings > Screen), kept in this browser. */
const KEY = 'clipora.layout';

function readChoice(): LayoutChoice {
  try {
    return normalizeLayoutChoice(localStorage.getItem(KEY));
  } catch {
    return 'auto';
  }
}

interface ScreenState {
  w: number;
  h: number;
  choice: LayoutChoice;
}

export const screenStore = createStore<ScreenState>({ w: window.innerWidth, h: window.innerHeight, choice: readChoice() });

window.addEventListener('resize', () => screenStore.set({ w: window.innerWidth, h: window.innerHeight }));

export const useLayoutChoice = () => useStore(screenStore, (s) => s.choice);
export const useScreenLayout = (): ScreenLayout => useStore(screenStore, (s) => screenLayout(s.w, s.h, s.choice));
export const useTooSmall = (): boolean => useStore(screenStore, (s) => tooSmallForLayout(s.w, s.h, s.choice));
export const currentLayout = (): ScreenLayout => {
  const s = screenStore.get();
  return screenLayout(s.w, s.h, s.choice);
};

export function setLayoutChoice(choice: LayoutChoice): void {
  screenStore.set({ choice });
  try {
    if (choice === 'auto') localStorage.removeItem(KEY);
    else localStorage.setItem(KEY, choice);
  } catch {
    /* storage blocked: kept for this visit only */
  }
}
