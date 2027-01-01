import { useCallback, useEffect, useRef, useState } from 'react';
import { AppWindow, ChevronDown, Loader2, ShieldCheck } from 'lucide-react';
import { invoke, formatBytes } from '../lib/tauri';
import { ltr, tildePath } from '../lib/paths';
import { useI18n, type MessageKey } from '../i18n';
import { Checkbox, PageHeader } from '../components/ui';
import Thumbnail from '../components/Thumbnail';
import TrashBar from '../components/TrashBar';
import LoadError from './apps/LoadError';

/** Installed apps, each with the files it keeps in the Library (PLAN 4.24). */
export default function UninstallView({ onStartCleaning }: { onStartCleaning: (items: CleanupItem[]) => void }) {
  const { t, tn } = useI18n();
  const [apps, setApps] = useState<AppFiles[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const latest = useRef(0);

  const load = useCallback(async () => {
    const run = ++latest.current;
    setApps(null);
    setError(null);
    try {
      const result = await invoke<AppFiles[]>('list_apps');
      if (run === latest.current) setApps(result);
    } catch (err) {
      if (run === latest.current) setError(String(err));
    }
  }, []);

  useEffect(() => {
    load();
    return () => {
      latest.current++;
      invoke('cancel_scan').catch(() => undefined);
    };
  }, [load]);

  const setMany = (ids: string[], on: boolean) =>
    setSelected(prev => {
      const next = new Set(prev);
      ids.forEach(id => (on ? next.add(id) : next.delete(id)));
      return next;
    });

  const wanted = query.trim().toLowerCase();
  const shown = (apps ?? []).filter(a => a.name.toLowerCase().includes(wanted));
  const chosen = (apps ?? []).flatMap(a => a.items).filter(i => selected.has(i.id));

  return (
    <>
      <PageHeader title={t('uninstall.title')} subtitle={t('apps.subtitle')} />
      <div className="flex-1 overflow-y-auto px-5 pb-5 space-y-4">
        <p className="text-[13px] text-muted">{t('uninstall.intro')}</p>
        {error && <LoadError error={error} onRetry={load} />}
        {!error && !apps && (
          <p className="flex items-center gap-2 text-sm text-muted" aria-live="polite">
            <Loader2 className="w-4 h-4 animate-spin" />{t('uninstall.loading')}
          </p>
        )}
        {apps && (
          <>
            <input
              type="search" value={query} onChange={(e) => setQuery(e.target.value)}
              placeholder={t('uninstall.search')} aria-label={t('uninstall.search')} className="field w-64"
            />
            {shown.length === 0 && <p className="text-sm text-muted">{t('uninstall.none')}</p>}
            {shown.length > 0 && (
              <ul className="card divide-y divide-outline overflow-hidden">
                {shown.map(app => {
                  const ids = app.items.map(i => i.id);
                  const count = ids.filter(id => selected.has(id)).length;
                  const others = app.items.length - (app.in_trash ? 0 : 1);
                  const expanded = open === app.id;
                  return (
                    <li key={app.id}>
                      <div className="flex items-center gap-3 px-4 py-2.5">
                        <Checkbox
                          checked={count === ids.length} partial={count > 0} disabled={app.blocked_by !== null}
                          onChange={() => setMany(ids, count < ids.length)}
                          label={t('large.select', { name: ltr(app.name) })}
                        />
                        <button
                          onClick={() => setOpen(expanded ? null : app.id)}
                          aria-expanded={expanded}
                          aria-label={t('uninstall.show', { name: ltr(app.name) })}
                          className="flex-1 min-w-0 flex items-center gap-3 text-start"
                        >
                          {app.in_trash
                            ? <span className="w-9 h-9 grid place-items-center text-muted shrink-0"><AppWindow className="w-5 h-5" /></span>
                            : <Thumbnail id={app.items[0].id} className="w-9 h-9 text-muted shrink-0" fallback={<AppWindow className="w-5 h-5" />} />}
                          <span className="flex-1 min-w-0">
                            <span className="block text-sm font-medium truncate">
                              {ltr(app.name)} <span className="text-xs font-normal text-muted">{app.version && ltr(app.version)}</span>
                            </span>
                            <span className={`block text-xs truncate ${app.blocked_by ? 'text-warning' : 'text-muted'}`}>
                              {app.blocked_by ? t('uninstall.running', { app: ltr(app.blocked_by) })
                                : app.in_trash ? t('uninstall.inTrash')
                                : others > 0 ? tn('uninstall.files', others) : t('uninstall.noFiles')}
                            </span>
                          </span>
                          <span className="text-sm tabular-nums shrink-0">{formatBytes(app.bytes)}</span>
                          <ChevronDown className={`w-4 h-4 text-muted shrink-0 transition-transform ${expanded ? 'rotate-180' : ''}`} />
                        </button>
                      </div>
                      {expanded && (
                        <ul className="pb-3 ps-11 pe-11 space-y-1.5">
                          {app.items.map(item => (
                            <li key={item.id} className="flex items-center gap-3 text-xs">
                              <Checkbox
                                checked={selected.has(item.id)} disabled={app.blocked_by !== null}
                                onChange={() => setMany([item.id], !selected.has(item.id))}
                                label={t('large.select', { name: ltr(tildePath(item.path)) })}
                              />
                              <span className="w-28 shrink-0 truncate">{t(`uninstall.${item.file_type}` as MessageKey)}</span>
                              <span className="flex-1 min-w-0 font-mono text-muted truncate rtl:text-end" dir="ltr" title={item.path}>{tildePath(item.path)}</span>
                              <span className="tabular-nums shrink-0">{formatBytes(item.size_bytes)}</span>
                            </li>
                          ))}
                          {app.kept.map(path => (
                            <li key={path} className="flex items-center gap-3 text-xs text-muted">
                              <ShieldCheck className="w-[18px] h-[18px] shrink-0" />
                              <span className="shrink-0">{t('uninstall.kept')}</span>
                              <span className="flex-1 min-w-0 font-mono truncate rtl:text-end" dir="ltr" title={path}>{tildePath(path)}</span>
                            </li>
                          ))}
                        </ul>
                      )}
                    </li>
                  );
                })}
              </ul>
            )}
          </>
        )}
      </div>
      {chosen.length > 0 && (
        <div className="shrink-0 px-3.5 pb-3.5">
          <TrashBar
            title={tn('large.selected', chosen.length)}
            note={t('large.selectedNote', { size: formatBytes(chosen.reduce((s, i) => s + i.size_bytes, 0)) })}
            prompt={t('large.typeDelete')}
            action={t('large.moveToTrash')}
            onConfirm={() => onStartCleaning(chosen)}
            clear={{ label: t('chat.clear'), onClear: () => setSelected(new Set()) }}
          />
        </div>
      )}
    </>
  );
}
