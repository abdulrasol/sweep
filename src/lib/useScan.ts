import { useCallback, useMemo, useRef, useState } from 'react';
import { Channel } from '@tauri-apps/api/core';
import { invoke } from './tauri';

type ScanProgressEvent =
  | { kind: 'phase'; label: string }
  | { kind: 'path'; path: string }
  | { kind: 'measuring'; done: number; total: number; bytes: number };

export interface ScanProgress {
  /** Null until the engine reports a phase. */
  phase: string | null;
  path: string;
  measuring: { done: number; total: number; bytes: number } | null;
}

export interface ScanRequest {
  path: string;
  modules: string[];
  ignoredPaths: string[];
  maxDepth: number;
}

const NO_PROGRESS: ScanProgress = { phase: null, path: '', measuring: null };

/** Items the app may select on its own: Safe, and not held open by a running app. */
export const isAutoSelectable = (i: CleanupItem) => i.status === 'SAFE' && !i.blocked_by;

/** Two scans with the same key give the same results, so Review does not scan again. */
export const scanKey = (r: ScanRequest) =>
  JSON.stringify([r.path, [...r.modules].sort(), r.maxDepth]);

/**
 * The last scan and the selection on it. It lives above the screens, so leaving Review
 * keeps both, and the disk map can show what the scan found safe.
 */
export function useScan(onCancelled: () => void) {
  const [items, setItems] = useState<CleanupItem[]>([]);
  const [scanning, setScanning] = useState(false);
  const [stopping, setStopping] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [progress, setProgress] = useState<ScanProgress>(NO_PROGRESS);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  /** Key of the scan on screen; null when there is none or it is out of date. */
  const [doneKey, setDoneKey] = useState<string | null>(null);

  const running = useRef(false);
  const cancelled = useRef(onCancelled);
  cancelled.current = onCancelled;

  const scan = useCallback(async (request: ScanRequest) => {
    // One scan at a time: the engine keeps the results of the last one only.
    if (running.current) return;
    running.current = true;
    setScanning(true);
    setStopping(false);
    setError(null);
    setProgress(NO_PROGRESS);
    try {
      const channel = new Channel<ScanProgressEvent>();
      channel.onmessage = (event) => {
        setProgress(prev =>
          event.kind === 'phase' ? { ...prev, phase: event.label }
          : event.kind === 'path' ? { ...prev, path: event.path }
          : { ...prev, measuring: event });
      };
      const found = await invoke<CleanupItem[]>('scan_environment', { ...request, onEvent: channel });
      setItems(found);
      setSelectedIds(new Set(found.filter(isAutoSelectable).map(i => i.id)));
      setDoneKey(scanKey(request));
    } catch (err) {
      if (String(err) === 'Scan cancelled.') {
        cancelled.current();
      } else {
        setError(String(err));
        // Marks the request as answered, so a failing scan does not restart in a loop.
        setDoneKey(scanKey(request));
      }
    } finally {
      running.current = false;
      setScanning(false);
    }
  }, []);

  const stop = useCallback(() => {
    setStopping(true);
    invoke('cancel_scan').catch(() => undefined);
  }, []);

  const select = useCallback((ids: string[], on: boolean) => {
    setSelectedIds(prev => {
      const next = new Set(prev);
      ids.forEach(id => (on ? next.add(id) : next.delete(id)));
      return next;
    });
  }, []);

  const drop = useCallback((id: string) => {
    setItems(prev => prev.filter(i => i.id !== id));
    setSelectedIds(prev => {
      if (!prev.has(id)) return prev;
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
  }, []);

  const invalidate = useCallback(() => setDoneKey(null), []);

  return useMemo(
    () => ({ items, scanning, stopping, error, progress, selectedIds, doneKey, scan, stop, select, drop, invalidate }),
    [items, scanning, stopping, error, progress, selectedIds, doneKey, scan, stop, select, drop, invalidate],
  );
}

export type ScanState = ReturnType<typeof useScan>;
