import { accentById } from './accents';

export type Theme = 'light' | 'dark';

/** macOS draws real glass behind the window; elsewhere the page paints its own backdrop. */
export const isMac = typeof navigator !== 'undefined' && /Macintosh/.test(navigator.userAgent);

export function savedTheme(): Theme {
  try {
    return localStorage.getItem('sweep_theme') === 'light' ? 'light' : 'dark';
  } catch {
    return 'dark';
  }
}

export function savedAccent(): string {
  try {
    return localStorage.getItem('sweep_accent') || 'emerald';
  } catch {
    return 'emerald';
  }
}

/** Puts the theme and accent on the page root, where the CSS tokens read them. */
export function applyAppearance(theme: Theme, accent: string): void {
  const root = document.documentElement;
  const a = accentById(accent);
  root.classList.remove('light', 'dark');
  root.classList.add(theme);
  root.style.setProperty('--fill-accent', a.fill);
  root.style.setProperty('--text-accent', theme === 'dark' ? a.light : a.fill);
}
