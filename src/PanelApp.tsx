import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppWindow, FileSearch, History, Orbit, Power, SlidersHorizontal, type LucideIcon } from 'lucide-react';
import { invoke, formatBytes, splitBytes } from './lib/tauri';
import { applyAppearance, savedAccent, savedTheme } from './lib/appearance';
import { moduleTitle } from './lib/modules';
import { detectLang, useI18n } from './i18n';

interface SafeSummary {
  bytes: number;
  count: number;
  tools: { module: string; bytes: number }[];
  /** Unix seconds; null when nothing has been scanned since Sweep opened. */
  scanned_at: number | null;
}

const act = (action: string) => { invoke('panel_action', { action }).catch(() => undefined); };

function Row({ icon: Icon, action, note, children }: { icon: LucideIcon; action: string; note?: string; children: ReactNode }) {
  return (
    <button onClick={() => act(action)} className="menu-row min-h-9">
      <Icon className="w-4 h-4 shrink-0" />
      <span className="flex-1">{children}</span>
      {note && <span className="text-xs opacity-80">{note}</span>}
    </button>
  );
}

/**
 * The menu bar panel (PLAN 4.19). It shows totals and opens the main window. It never
 * removes anything; the engine refuses removals from this window.
 */
export default function PanelApp() {
  const { t, td, tn, lang, setLang } = useI18n();
  const [sys, setSys] = useState<SystemInfo | null>(null);
  const [safe, setSafe] = useState<SafeSummary | null>(null);
  const [history, setHistory] = useState<HistorySummary | null>(null);
  const box = useRef<HTMLDivElement | null>(null);

  const refresh = useCallback(() => {
    // The main window may have changed these since the panel was last open.
    applyAppearance(savedTheme(), savedAccent());
    setLang(detectLang());
    invoke<SystemInfo>('get_system_info').then(setSys).catch(() => undefined);
    invoke<SafeSummary>('get_safe_summary').then(setSafe).catch(() => undefined);
    invoke<HistorySummary>('get_history').then(setHistory).catch(() => undefined);
  }, [setLang]);

  useEffect(() => {
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [refresh]);

  useEffect(() => {
    if (!box.current) return;
    const observer = new ResizeObserver(() => {
      if (box.current) invoke('resize_panel', { height: box.current.offsetHeight }).catch(() => undefined);
    });
    observer.observe(box.current);
    return () => observer.disconnect();
  }, []);

  const total = sys?.disk_total ?? 0;
  const used = total - (sys?.disk_free ?? 0);
  const safeBytes = Math.min(safe?.bytes ?? 0, used);
  const share = (bytes: number) => (total > 0 ? `${(bytes / total) * 100}%` : '0%');
  const [freeValue, freeUnit] = sys ? splitBytes(sys.disk_free) : ['–', ''];
  const top = safe?.tools.slice(0, 2) ?? [];
  const rest = safe?.tools.slice(2) ?? [];
  const scanned = safe?.scanned_at ?? null;
  const time = scanned === null ? '' : new Date(scanned * 1000)
    .toLocaleTimeString(lang === 'ar' ? 'ar-u-nu-latn' : undefined, { hour: 'numeric', minute: '2-digit' });

  return (
    <div ref={box} className="p-3.5 space-y-2.5">
      {/* A light tint keeps the text readable when the desktop behind the glass is busy. */}
      <div aria-hidden className="hidden mac:block fixed inset-0 m-0! -z-10 rounded-[24px] bg-(--panel-tint)" />
      <section className="px-2 pt-1.5 space-y-2.5">
        <div className="flex items-baseline justify-between">
          <h1 className="text-[13px] font-semibold">{t('nav.startupDisk')}</h1>
          <span className="text-xs text-muted">{sys ? t('panel.of', { size: formatBytes(total) }) : ''}</span>
        </div>
        <p className="flex items-baseline gap-1.5">
          <span className="text-[34px] leading-none font-semibold tracking-tight">{freeValue}</span>
          <span className="text-sm text-muted">{freeUnit}{t('nav.free')}</span>
        </p>
        <div className="flex gap-0.5 h-2.5 rounded-full overflow-hidden bg-fill" aria-hidden>
          <div className="bg-muted" style={{ width: share(used - safeBytes) }} />
          <div className="bg-accent" style={{ width: share(safeBytes) }} />
        </div>
        <div className="flex gap-3.5 text-xs text-muted">
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-muted" />{t('panel.used')}</span>
          <span className="flex items-center gap-1.5"><span className="w-2 h-2 rounded-full bg-accent" />{t('panel.safe')}</span>
        </div>
      </section>

      <section className="rounded-2xl p-3 bg-card space-y-2.5">
        <div className="flex items-baseline justify-between gap-2">
          <h2 className="text-[15px] font-semibold">
            {scanned === null ? t('panel.noScan')
              : safe && safe.count > 0 ? t('panel.safeToClean', { size: formatBytes(safe.bytes) })
              : t('panel.nothing')}
          </h2>
          {safe && safe.count > 0 && <span className="text-xs text-muted">{tn('review.items', safe.count)}</span>}
        </div>
        {scanned === null && <p className="text-[13px] text-muted">{t('panel.noScanHint')}</p>}
        {top.length > 0 && (
          <ul className="space-y-1.5 text-[13px]">
            {top.map(x => (
              <li key={x.module} className="flex justify-between gap-3">
                <span className="truncate">{td(`module.${x.module}.title`, moduleTitle(x.module))}</span>
                <span className="text-muted whitespace-nowrap">{formatBytes(x.bytes)}</span>
              </li>
            ))}
            {rest.length > 0 && (
              <li className="flex justify-between gap-3">
                <span>{tn('panel.more', rest.length)}</span>
                <span className="text-muted whitespace-nowrap">{formatBytes(rest.reduce((s, x) => s + x.bytes, 0))}</span>
              </li>
            )}
          </ul>
        )}
        <div className="flex gap-2">
          {scanned === null ? (
            <button onClick={() => act('scan')} className="btn btn-primary flex-1">{t('panel.scan')}</button>
          ) : (
            <>
              <button onClick={() => act('review')} className="btn btn-primary flex-1">{t('panel.review')}</button>
              <button onClick={() => act('rescan')} className="btn">{t('panel.scanAgain')}</button>
            </>
          )}
        </div>
        {time && <p className="text-xs text-muted">{t('panel.lastScan', { time })}</p>}
      </section>

      <nav>
        <Row icon={FileSearch} action="large">{t('nav.large')}</Row>
        <Row icon={Orbit} action="map">{t('nav.map')}</Row>
        <Row
          icon={History} action="history"
          note={history && history.last_30_days_freed > 0 ? t('panel.last30', { size: formatBytes(history.last_30_days_freed) }) : undefined}
        >
          {t('nav.history')}
        </Row>
      </nav>
      <div className="mx-2 px-0.5 py-2 border-y border-outline flex justify-between text-xs text-muted">
        <span>{t('nav.cpu', { value: sys ? `${Math.round(sys.cpu_usage)}%` : '–' })}</span>
        <span>{t('nav.memory', { value: sys ? formatBytes(sys.ram_used) : '–' })}</span>
      </div>
      <nav>
        <Row icon={AppWindow} action="open">{t('panel.open')}</Row>
        <Row icon={SlidersHorizontal} action="settings">{t('menu.settings')}</Row>
        <Row icon={Power} action="quit">{t('menu.quit')}</Row>
      </nav>
    </div>
  );
}
