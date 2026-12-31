import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowUp, Check, File as FileIcon, Folder, FolderOpen, Home, Loader2, Orbit, RefreshCw, Trash2 } from 'lucide-react';
import { invoke, formatBytes } from '../lib/tauri';
import { layoutBubbles } from '../lib/bubbles';
import { cacheMap, clearDiskMapCache, getCachedMap } from '../lib/diskMapCache';
import { baseName, ltr, safeBytesIn, tildePath } from '../lib/paths';
import { useI18n } from '../i18n';
import { Checkbox, Liquid, PageHeader, Segmented } from '../components/ui';
import TrashBar from '../components/TrashBar';

interface DiskMapViewProps {
  /** The folder chosen on the Scan screen, offered as a shortcut. */
  scanPath: string;
  /** Items of the last scan: the Safe ones fill the bubbles with green. */
  found: CleanupItem[];
  onStartCleaning: (items: CleanupItem[]) => void;
  onReview: () => void;
}

type Layout = 'bubbles' | 'list';

const HUES = ['#6d7cff', '#ff7aa8', '#2fa8ff', '#ffa83d', '#b06bff', '#ff7a5c'];
/** The list shows every entry; more bubbles than this are too small to read. */
const MAX_BUBBLES = 11;
/** Entries below this share of the folder join the "smaller items" bubble. */
const MIN_SHARE = 0.004;
const OTHER = '__other__';

interface Cell { key: string; entry: MapEntry | null; label: string; size: number }

export default function DiskMapView({ scanPath, found, onStartCleaning, onReview }: DiskMapViewProps) {
  const { t, tn, num } = useI18n();
  const [map, setMap] = useState<DiskMap | null>(null);
  // Absolute paths from the starting folder down to the folder on screen.
  const [trail, setTrail] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [fromCache, setFromCache] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [prepareError, setPrepareError] = useState<string | null>(null);
  const [box, setBox] = useState({ w: 0, h: 0 });
  const [layout, setLayout] = useState<Layout>('bubbles');
  /** The bubble described in the bottom bar. */
  const [focused, setFocused] = useState<string | null>(null);
  /** Paths picked for the Trash. */
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [preparing, setPreparing] = useState(false);

  const boxRef = useRef<HTMLDivElement | null>(null);
  // Only the newest request may update the screen.
  const requestId = useRef(0);
  const measuring = useRef(false);

  const show = useCallback((result: DiskMap, nextTrail: string[], cached: boolean) => {
    setMap(result);
    setTrail(nextTrail);
    setFromCache(cached);
    setFocused(result.entries[0]?.path ?? null);
    setSelected(new Set());
  }, []);

  const load = useCallback(async (
    path: string,
    nextTrail: (resolved: string) => string[],
    force = false,
  ) => {
    const id = ++requestId.current;
    // Stops a measurement still running for an earlier folder, but never a scan.
    if (measuring.current) await invoke('cancel_scan').catch(() => {});
    if (id !== requestId.current) return;
    const cached = force ? undefined : getCachedMap(path);
    if (cached) {
      setBusy(false);
      setError(null);
      show(cached, nextTrail(cached.path), true);
      return;
    }
    setBusy(true);
    setError(null);
    measuring.current = true;
    try {
      const result = await invoke<DiskMap>('get_disk_map', { path });
      if (id !== requestId.current) return;
      cacheMap(path, result);
      show(result, nextTrail(result.path), false);
    } catch (err) {
      if (id !== requestId.current) return;
      const message = typeof err === 'string' ? err : String(err);
      if (message !== 'Search cancelled.') setError(message);
    } finally {
      if (id === requestId.current) {
        measuring.current = false;
        setBusy(false);
      }
    }
  }, [show]);

  const start = (path: string) => load(path, resolved => [resolved]);
  const open = (path: string) => load(path, () => [...trail, path]);
  const goTo = (index: number) => load(trail[index], () => trail.slice(0, index + 1));
  const refresh = () => {
    if (!map) return;
    clearDiskMapCache();
    load(map.path, () => trail, true);
  };

  const cancel = () => {
    requestId.current++;
    measuring.current = false;
    setBusy(false);
    invoke('cancel_scan').catch(() => {});
  };

  const chooseFolder = async () => {
    try {
      const chosen = await invoke<string | null>('select_directory');
      if (chosen) start(chosen);
    } catch {
      // The dialog was closed or failed; keep the current map.
    }
  };

  useEffect(() => {
    const el = boxRef.current;
    if (!el) return;
    const observer = new ResizeObserver(entries => {
      const { width, height } = entries[0].contentRect;
      setBox({ w: Math.floor(width), h: Math.floor(height) });
    });
    observer.observe(el);
    return () => observer.disconnect();
  }, [map, layout]);

  const toggle = (path: string) =>
    setSelected(prev => {
      const next = new Set(prev);
      if (!next.delete(path)) next.add(path);
      return next;
    });

  const cells = useMemo<Cell[]>(() => {
    if (!map) return [];
    const shown = map.entries.filter((e, i) => i < MAX_BUBBLES && e.size >= map.total * MIN_SHARE);
    const rest = map.entries.slice(shown.length);
    const other = map.other + rest.reduce((s, e) => s + e.size, 0);
    const list: Cell[] = shown.map(entry => ({ key: entry.path, entry, label: entry.name, size: entry.size }));
    if (other > 0) {
      list.push({ key: OTHER, entry: null, label: t('map.other', { n: num(map.other_count + rest.length) }), size: other });
    }
    return list.sort((a, b) => b.size - a.size);
  }, [map, t, num]);

  const bubbles = useMemo(() => layoutBubbles(cells.map(c => c.size), box.w, box.h), [cells, box]);

  const chosen = (map?.entries ?? []).filter(e => selected.has(e.path));
  const share = (size: number) => (map && map.total > 0 ? (size / map.total) * 100 : 0);
  const safeOf = useMemo(() => {
    const known = new Map((map?.entries ?? []).map(e => [e.path, safeBytesIn(e.path, e.size, found)]));
    return (path: string) => known.get(path) ?? 0;
  }, [map, found]);
  const current = map?.entries.find(e => e.path === focused) ?? null;

  const startCleaning = async () => {
    if (!map) return;
    setPreparing(true);
    setPrepareError(null);
    try {
      const items = await invoke<CleanupItem[]>('register_map_items', {
        base: map.path,
        paths: chosen.map(e => e.path),
      });
      if (items.length > 0) onStartCleaning(items);
    } catch (err) {
      setPrepareError(t('map.prepareFailed', { error: typeof err === 'string' ? err : String(err) }));
    } finally {
      setPreparing(false);
    }
  };

  const starters = (
    <>
      <button onClick={() => start('')} disabled={busy} className="btn"><Home className="w-3.5 h-3.5" />{t('map.home')}</button>
      {scanPath && (
        <button onClick={() => start(scanPath)} disabled={busy} title={tildePath(scanPath)} className="btn">{t('map.scanFolder')}</button>
      )}
      <button onClick={chooseFolder} disabled={busy} className="btn"><FolderOpen className="w-3.5 h-3.5" />{t('map.chooseFolder')}</button>
    </>
  );

  const progress = busy && (
    <div className="flex items-center gap-3 text-[13px] text-muted" aria-live="polite">
      <Loader2 className="w-4 h-4 animate-spin" /> {t('map.measuring')}
      <button onClick={cancel} className="btn">{t('map.cancel')}</button>
    </div>
  );

  const header = (
    <PageHeader title={t('map.title')} subtitle={found.length > 0 ? t('map.bubbleIntro') : t('map.bubbleIntroNoScan')}>
      {map && (
        <Segmented<Layout>
          label={t('map.view')} value={layout} onChange={setLayout}
          options={[{ id: 'bubbles', label: t('map.bubbles') }, { id: 'list', label: t('map.list') }]}
        />
      )}
    </PageHeader>
  );

  if (!map) {
    return (
      <>
        {header}
        <div className="flex-1 grid place-items-center px-8 pb-14">
          <div className="flex flex-col items-center gap-4 text-center max-w-md">
            <Orbit className="w-10 h-10 text-muted" strokeWidth={1.3} />
            <div className="space-y-1">
              <h2 className="text-[17px] font-semibold">{t('map.start')}</h2>
              <p className="text-[13px] text-muted">{t('map.startHint')}</p>
            </div>
            {error && <p className="text-[13px] text-error">{t('map.failed', { error })}</p>}
            {progress || <div className="flex flex-wrap justify-center gap-2">{starters}</div>}
          </div>
        </div>
      </>
    );
  }

  return (
    <>
      {header}
      <div className="shrink-0 px-5 pb-1 flex flex-wrap items-center gap-2">
        <div className="flex items-center h-9 rounded-full bg-control px-1.5 min-w-0" dir="ltr">
          <button
            onClick={() => goTo(trail.length - 2)}
            disabled={trail.length < 2 || busy}
            aria-label={t('map.up')}
            title={t('map.up')}
            className="w-7 h-7 rounded-full grid place-items-center hover:bg-fill disabled:opacity-35"
          >
            <ArrowUp className="w-3.5 h-3.5" />
          </button>
          <nav className="flex items-center min-w-0 overflow-hidden text-[13px]" aria-label={t('map.label', { path: tildePath(map.path) })}>
            {trail.map((p, i) => {
              const last = i === trail.length - 1;
              return (
                <button
                  key={p}
                  dir="ltr"
                  onClick={() => goTo(i)}
                  disabled={last || busy}
                  title={tildePath(p)}
                  className={`h-7 px-2 rounded-full truncate max-w-[160px] ${last ? 'font-semibold' : 'text-muted hover:bg-fill'}`}
                >
                  {i === 0 ? tildePath(p) : baseName(p)}
                </button>
              );
            })}
          </nav>
        </div>
        <span className="text-xs text-muted">{t('map.total', { size: formatBytes(map.total) })}</span>
        <span className="flex-1" />
        {progress || (
          <>
            {starters}
            <button onClick={refresh} title={fromCache ? t('map.cached') : t('map.refresh')} aria-label={t('map.refresh')} className="btn btn-icon">
              <RefreshCw className="w-3.5 h-3.5" />
            </button>
          </>
        )}
      </div>
      {(error || prepareError) && (
        <p className="px-5 pt-1 text-[13px] text-error">{error ? t('map.failed', { error }) : prepareError}</p>
      )}

      {layout === 'bubbles' ? (
        <div
          ref={boxRef}
          dir="ltr"
          role="group"
          aria-label={t('map.label', { path: tildePath(map.path) })}
          className={`relative flex-1 min-h-0 mx-5 my-2 transition-opacity ${busy ? 'opacity-50' : ''}`}
        >
          {cells.length === 0 && <p className="absolute inset-0 grid place-items-center text-sm text-muted" dir="auto">{t('map.empty')}</p>}
          {bubbles.map((b, i) => {
            const { key, entry, label, size } = cells[i];
            const picked = entry !== null && selected.has(entry.path);
            const percent = t('map.percent', { value: share(size).toFixed(share(size) < 10 ? 1 : 0) });
            const text = `${label}, ${formatBytes(size)}, ${percent}`;
            const style = {
              left: b.x - b.r, top: b.y - b.r, width: b.r * 2, height: b.r * 2,
              ['--hue' as string]: entry ? HUES[(i + trail.length - 1) % HUES.length] : '#8a979c',
              animationDelay: `${i * 35}ms`,
            };
            const inside = (
              <>
                {entry && <Liquid level={safeOf(entry.path) / size} color="rgba(16, 185, 129, .88)" wave={12} />}
                <span aria-hidden className="shine" />
                {b.r >= 34 && (
                  <span className="absolute inset-0 flex flex-col items-center justify-center px-[9%] text-center">
                    <span className="font-bold tracking-tight leading-[1.15] whitespace-nowrap" style={{ fontSize: Math.min(32, Math.max(11, b.r * 0.24)) }}>
                      {formatBytes(size)}
                    </span>
                    <span className="max-w-full truncate font-medium" dir="auto" style={{ fontSize: Math.min(14, Math.max(10.5, b.r * 0.13)) }}>{label}</span>
                  </span>
                )}
                {picked && (
                  <span aria-hidden className="absolute top-[12%] left-1/2 -translate-x-1/2 z-10 w-5 h-5 rounded-full bg-primary text-white grid place-items-center">
                    <Check className="w-3 h-3" strokeWidth={3} />
                  </span>
                )}
              </>
            );
            if (!entry) return <div key={`${map.path}:${key}`} className="bubble" style={style} title={text}>{inside}</div>;
            return (
              <button
                key={`${map.path}:${key}`}
                className="bubble"
                style={style}
                title={text}
                aria-label={text}
                aria-pressed={focused === entry.path}
                disabled={busy}
                onClick={(e) => {
                  setFocused(entry.path);
                  if (e.metaKey || e.ctrlKey) toggle(entry.path);
                }}
                onDoubleClick={() => { if (entry.is_dir) open(entry.path); }}
              >
                {inside}
              </button>
            );
          })}
        </div>
      ) : (
        <ul className={`flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-0.5 ${busy ? 'opacity-50' : ''}`}>
          {map.entries.length === 0 && <li className="py-14 text-center text-sm text-muted">{t('map.empty')}</li>}
          {map.entries.map(entry => (
            <li
              key={entry.path}
              onClick={() => setFocused(entry.path)}
              onDoubleClick={() => { if (entry.is_dir && !busy) open(entry.path); }}
              className={`flex items-center gap-3 px-3 py-2 rounded-2xl text-[13px] ${focused === entry.path ? 'bg-fill' : 'hover:bg-card'}`}
            >
              <Checkbox checked={selected.has(entry.path)} onChange={() => toggle(entry.path)} label={t('map.select', { name: entry.name })} />
              {entry.is_dir ? <Folder className="w-4 h-4 shrink-0 text-accent" /> : <FileIcon className="w-4 h-4 shrink-0 text-muted" />}
              {entry.is_dir ? (
                <button onClick={() => open(entry.path)} disabled={busy} title={t('map.openFolder')} dir="ltr" className="w-[34%] font-semibold truncate text-start hover:underline">
                  {entry.name}
                </button>
              ) : (
                <span dir="ltr" title={tildePath(entry.path)} className="w-[34%] font-semibold truncate text-start">{entry.name}</span>
              )}
              <span aria-hidden className="flex-1 h-1.5 rounded-full bg-fill overflow-hidden flex">
                <span className="h-full bg-muted" style={{ width: `${share(entry.size - safeOf(entry.path))}%` }} />
                <span className="h-full bg-[#10b981]" style={{ width: `${share(safeOf(entry.path))}%` }} />
              </span>
              <span className="w-12 text-end text-xs text-muted">{t('map.percent', { value: share(entry.size).toFixed(1) })}</span>
              <span className="w-20 text-end font-semibold">{formatBytes(entry.size)}</span>
            </li>
          ))}
        </ul>
      )}

      <div className="shrink-0 px-3.5 pb-3.5">
        {chosen.length > 0 ? (
          <TrashBar
            title={`${tn('map.selected', chosen.length)}: ${chosen.map(e => ltr(e.name)).join(', ')}`}
            note={t('map.selectedNote', { size: formatBytes(chosen.reduce((s, e) => s + e.size, 0)) })}
            prompt={t('map.typeDelete')}
            action={t('map.moveToTrash')}
            busy={preparing || busy}
            onConfirm={startCleaning}
            clear={{ label: t('map.clearSelection'), onClear: () => setSelected(new Set()) }}
          />
        ) : (
          <div className="glass min-h-[58px] rounded-[29px] ps-[22px] pe-2.5 py-2.5 flex items-center gap-2.5">
            {current ? (
              <>
                <div className="flex-1 min-w-0" aria-live="polite">
                  <div className="text-[15px] font-semibold truncate"><bdi dir="ltr">{current.name}</bdi>, {formatBytes(current.size)}</div>
                  <div className="text-xs text-muted truncate">
                    {t('map.share', { value: share(current.size).toFixed(share(current.size) < 10 ? 1 : 0) })}
                    {safeOf(current.path) > 0 && `. ${t('map.safe', { size: formatBytes(safeOf(current.path)) })}`}
                  </div>
                </div>
                <button onClick={() => toggle(current.path)} className="btn h-[38px]"><Trash2 className="w-3.5 h-3.5" />{t('map.pickForTrash')}</button>
                {safeOf(current.path) > 0 && (
                  <button onClick={onReview} className="btn h-[38px]">
                    <span className="w-2 h-2 rounded-full bg-[#10b981]" />{t('map.reviewSafe')}
                  </button>
                )}
                {current.is_dir && (
                  <button onClick={() => open(current.path)} disabled={busy} className="btn btn-primary h-[38px]">{t('map.open')}</button>
                )}
              </>
            ) : (
              <p className="text-[13px] text-muted">{t('map.pickHint')}</p>
            )}
          </div>
        )}
      </div>
    </>
  );
}
