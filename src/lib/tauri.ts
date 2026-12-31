import { invoke as tauriInvoke } from '@tauri-apps/api/core';

/** Typed bridge to Sweep's Rust commands. */
export const invoke = async <T = unknown>(cmd: string, args?: Record<string, unknown>): Promise<T> => {
  try {
    return await tauriInvoke<T>(cmd, args);
  } catch (err) {
    console.error(`Tauri invoke error [${cmd}]:`, err);
    throw err;
  }
};

/** Number and unit of a byte count, in decimal units like Finder (1 GB = 1000 MB). */
export const splitBytes = (bytes: number): [value: string, unit: string] => {
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  let value = bytes;
  let unit = 0;
  while (value >= 1000 && unit < units.length - 1) {
    value /= 1000;
    unit++;
  }
  return [value.toFixed(unit === 0 ? 0 : 1), units[unit]];
};

/** A byte count as text, isolated so it reads "1.2 GB" inside Arabic text too. */
export const formatBytes = (bytes: number): string => `\u2066${splitBytes(bytes).join(' ')}\u2069`;

/** Open an https link in the default browser (handled in Rust). */
export const openExternal = (url: string) => invoke<void>('open_external', { url });
