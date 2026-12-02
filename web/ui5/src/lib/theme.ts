import { writable } from 'svelte/store';

export type ThemeName = 'light' | 'dark';

export const THEME_KEY = 'osb.theme';

export const theme = writable<ThemeName>('light');

type Store = { getItem(key: string): string | null; setItem(key: string, value: string): void };

function box(): Store {
  const wrapped = (window as unknown as { clStorage?: { local: Store } }).clStorage;
  return wrapped?.local || localStorage;
}

export function storedTheme(): ThemeName | null {
  try {
    const value = box().getItem(THEME_KEY);
    if (value === 'light' || value === 'dark') return value;
  } catch {
    /* storage off */
  }
  return null;
}

function systemTheme(): ThemeName {
  try {
    if (window.matchMedia('(prefers-color-scheme: dark)').matches) return 'dark';
  } catch {
    /* no media query */
  }
  return 'light';
}

export function setTheme(next: ThemeName) {
  document.documentElement.dataset.theme = next;
  try {
    box().setItem(THEME_KEY, next);
  } catch {
    /* storage off */
  }
  theme.set(next);
}

export function initTheme() {
  const chosen = storedTheme();
  const next = chosen ?? systemTheme();
  document.documentElement.dataset.theme = next;
  theme.set(next);
}
