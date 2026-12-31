/**
 * Accent colors offered in Settings. `fill` sits behind white text; `light` is the
 * readable text shade on dark glass.
 */
export const ACCENTS = [
  { id: 'emerald', label: 'Emerald', fill: '#047857', light: '#34d399' },
  { id: 'blue', label: 'Blue', fill: '#2563eb', light: '#7ab0ff' },
  { id: 'violet', label: 'Violet', fill: '#7c3aed', light: '#b79dff' },
  { id: 'rose', label: 'Rose', fill: '#be123c', light: '#fb8596' },
  { id: 'amber', label: 'Amber', fill: '#a14a06', light: '#fbbf24' },
] as const;

export const accentById = (id: string) => ACCENTS.find(a => a.id === id) ?? ACCENTS[0];
