import { useEffect, useMemo, useState } from 'react';
import { AlertTriangle, ChevronDown, EyeOff, FolderSearch, ListChecks, Lock, RefreshCw, Search, Square, Trash2 } from 'lucide-react';
import { invoke, formatBytes } from '../lib/tauri';
import { BrandTile, tileColor } from '../lib/brands';
import { goesPermanent } from '../lib/deleteMode';
import { moduleDef, moduleTitle } from '../lib/modules';
import { formatAge } from '../lib/age';
import { baseName, isToolItem, tildePath } from '../lib/paths';
import { isAutoSelectable, type ScanState } from '../lib/useScan';
import { useI18n, type MessageKey } from '../i18n';
import { Checkbox, Dropdown, Orb, PageHeader, type Option } from '../components/ui';
import ConfirmSheet from '../components/ConfirmSheet';

interface ReviewViewProps {
  scan: ScanState;
  /** A folder was chosen, so a scan can run. */
  canScan: boolean;
  scanPath: string;
  deleteMode: 'trash' | 'permanent';
  confirming: boolean;
  onConfirmingChange: (open: boolean) => void;
  onIgnore: (path: string) => void;
  onStartCleaning: (items: CleanupItem[]) => void;
  onScanAgain: () => void;
  onChangeScope: () => void;
}

type SortKey = 'size' | 'name' | 'age';

const ALL = 'ALL';
/** Tool buttons shown side by side; the rest are in a menu. */
const TOOL_BUTTONS = 6;
const GROUP_ORDER = ['Projects', 'Dev Tools', 'AI Tools', 'Editors', 'System & Apps'];
const LEVELS: { id: SafetyLevel; label: MessageKey; color: string; text: string }[] = [
  { id: 'SAFE', label: 'safety.safe', color: '#10b981', text: 'text-safe' },
  { id: 'REVIEW', label: 'safety.review', color: '#f5a524', text: 'text-warning' },
  { id: 'DANGER', label: 'safety.danger', color: '#f2555a', text: 'text-error' },
];
const levelOf = (id: SafetyLevel) => LEVELS.find(l => l.id === id) ?? LEVELS[2];

const sum = (list: CleanupItem[]) => list.reduce((acc, i) => acc + i.size_bytes, 0);

function groupBy(items: CleanupItem[], key: (i: CleanupItem) => string): [string, CleanupItem[]][] {
  const map = new Map<string, CleanupItem[]>();
  for (const i of items) {
    const list = map.get(key(i));
    if (list) list.push(i);
    else map.set(key(i), [i]);
  }
  return [...map.entries()];
}

/** Bar length on a square-root scale, so small items stay visible next to huge ones. */
const barWidth = (size: number, max: number) =>
  size <= 0 || max <= 0 ? 0 : Math.max(3, Math.min(100, Math.sqrt(size / max) * 100));

export default function ReviewView({
  scan, canScan, scanPath, deleteMode, confirming, onConfirmingChange,
  onIgnore, onStartCleaning, onScanAgain, onChangeScope,
}: ReviewViewProps) {
  const { t, td, tn, num } = useI18n();
  const { items, selectedIds, select } = scan;

  const [query, setQuery] = useState('');
  const [level, setLevel] = useState<string>(ALL);
  const [tool, setTool] = useState<string>(ALL);
  const [group, setGroup] = useState<string>(ALL);
  const [type, setType] = useState<string>(ALL);
  const [age, setAge] = useState<string>(ALL);
  const [sortKey, setSortKey] = useState<SortKey>('size');
  const [expanded, setExpanded] = useState<Set<string>>(new Set());

  const tools = useMemo(
    () => groupBy(items, i => i.module)
      .map(([id, list]) => ({ id, count: list.length, size: sum(list) }))
      .sort((a, b) => b.size - a.size),
    [items],
  );
  const groups = useMemo(
    () => groupBy(items, i => i.group)
      .sort((a, b) => (GROUP_ORDER.indexOf(a[0]) + 99) % 99 - (GROUP_ORDER.indexOf(b[0]) + 99) % 99),
    [items],
  );
  const types = useMemo(() => groupBy(items, i => i.type).sort((a, b) => sum(b[1]) - sum(a[1])), [items]);

  // A new scan or a removal may leave a chosen filter with nothing behind it.
  useEffect(() => {
    if (tool !== ALL && !tools.some(x => x.id === tool)) setTool(ALL);
    if (group !== ALL && !groups.some(([g]) => g === group)) setGroup(ALL);
    if (type !== ALL && !types.some(([x]) => x === type)) setType(ALL);
  }, [tools, groups, types, tool, group, type]);

  /** Every filter but the safety level: the three tiles show totals of these. */
  const matching = useMemo(() => {
    const q = query.trim().toLowerCase();
    const oldest = age === ALL ? null : Date.now() / 1000 - Number(age) * 86_400;
    return items.filter(i =>
      (tool === ALL || i.module === tool) &&
      (group === ALL || i.group === group) &&
      (type === ALL || i.type === type) &&
      (oldest === null || (i.last_active !== null && i.last_active < oldest)) &&
      (!q || [i.path, i.type, i.file_type, moduleTitle(i.module), td(`module.${i.module}.title`, '')]
        .some(text => text.toLowerCase().includes(q))),
    );
  }, [items, tool, group, type, age, query, td]);

  const visible = useMemo(() => {
    const list = matching.filter(i => level === ALL || i.status === level);
    return list.sort((a, b) => {
      if (sortKey === 'size') return b.size_bytes - a.size_bytes;
      if (sortKey === 'age') {
        return (a.last_active ?? Number.MAX_SAFE_INTEGER) - (b.last_active ?? Number.MAX_SAFE_INTEGER);
      }
      return a.path.localeCompare(b.path);
    });
  }, [matching, level, sortKey]);

  const selected = useMemo(() => items.filter(i => selectedIds.has(i.id)), [items, selectedIds]);
  const visibleIds = useMemo(() => new Set(visible.map(i => i.id)), [visible]);
  const hiddenSelected = selected.filter(i => !visibleIds.has(i.id)).length;
  const selectable = visible.filter(i => !i.blocked_by);
  const allShown = selectable.length > 0 && selectable.every(i => selectedIds.has(i.id));
  const forGood = deleteMode === 'permanent' ? selected.length : selected.filter(goesPermanent).length;
  const maxSize = visible.reduce((m, i) => Math.max(m, i.size_bytes), 1);
  const nowMs = Date.now();
  const filtered = [level, tool, group, type, age].some(f => f !== ALL) || query !== '';

  const clearFilters = () => {
    [setLevel, setTool, setGroup, setType, setAge].forEach(set => set(ALL));
    setQuery('');
  };

  const toggle = (item: CleanupItem) => {
    if (!item.blocked_by) select([item.id], !selectedIds.has(item.id));
  };

  const toolName = (id: string) => td(`module.${id}.title`, moduleTitle(id));

  // ----- Scanning, or nothing to show --------------------------------------------

  if (scan.scanning) {
    const { phase, path, measuring } = scan.progress;
    const part = measuring && measuring.total > 0 ? measuring.done / measuring.total : 0;
    return (
      <>
        <PageHeader title={t('review.pageTitle')} subtitle={t('review.scanning')} />
        <div className="flex-1 grid place-items-center px-8 pb-14">
          <div className="w-full max-w-md flex flex-col items-center gap-5 text-center">
            <span className="scale-[1.9] my-7"><Orb level={Math.max(part, 0.12)} color="#10b981" /></span>
            <div className="space-y-1 w-full" aria-live="polite">
              <p className="text-[15px] font-semibold">{phase ?? t('review.phaseInit')}…</p>
              <p className="font-mono text-xs text-muted truncate" dir="ltr" title={path || scanPath}>{tildePath(path || scanPath)}</p>
            </div>
            {measuring && (
              <div className="w-full space-y-1.5">
                <div
                  className="h-2 rounded-full bg-fill overflow-hidden"
                  role="progressbar" aria-valuemin={0} aria-valuemax={measuring.total} aria-valuenow={measuring.done}
                >
                  <div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${Math.max(part * 100, 1.5)}%` }} />
                </div>
                <div className="flex justify-between text-xs text-muted">
                  <span>{t('review.progress', { done: num(measuring.done), total: num(measuring.total) })}</span>
                  <span>{formatBytes(measuring.bytes)}</span>
                </div>
              </div>
            )}
            <button onClick={scan.stop} disabled={scan.stopping} className="btn">
              <Square className="w-3.5 h-3.5" />
              {scan.stopping ? t('review.stopping') : t('review.stop')}
            </button>
          </div>
        </div>
      </>
    );
  }

  if (items.length === 0) {
    return (
      <>
        <PageHeader title={t('review.pageTitle')} subtitle={scan.doneKey ? undefined : t('review.notScanned')} />
        <div className="flex-1 grid place-items-center px-8 pb-14">
          <div className="flex flex-col items-center gap-4 text-center max-w-sm">
            <ListChecks className="w-9 h-9 text-muted" strokeWidth={1.4} />
            <p className={`text-sm ${scan.error ? 'text-error' : ''}`}>
              {scan.error ? t('review.scanFailed', { error: scan.error })
                : scan.doneKey ? t('review.nothingToClean')
                : t('review.pickFolder')}
            </p>
            <div className="flex flex-wrap justify-center gap-2.5">
              {canScan && (
                <button onClick={onScanAgain} className="btn"><RefreshCw className="w-3.5 h-3.5" />{t('review.scanAgain')}</button>
              )}
              <button onClick={onChangeScope} className="btn btn-primary">{t('review.goToScan')}</button>
            </div>
          </div>
        </div>
      </>
    );
  }

  // ----- Results -------------------------------------------------------------------

  const shownTools = tools.slice(0, TOOL_BUTTONS);
  const moreTools = tools.slice(TOOL_BUTTONS);
  const ageOptions: Option<string>[] = [
    { id: ALL, label: t('review.anyActivity') },
    ...[30, 90, 180].map(n => ({ id: String(n), label: t('review.olderDays', { n }) })),
    { id: '365', label: t('review.olderYear') },
  ];
  const sortOptions: Option<SortKey>[] = [
    { id: 'size', label: t('review.sortSize') },
    { id: 'name', label: t('review.sortName') },
    { id: 'age', label: t('review.sortAge') },
  ];
  const moreSelected = moreTools.some(x => x.id === tool);

  return (
    <>
      <PageHeader title={t('review.pageTitle')} subtitle={tn('review.found', items.length, { size: formatBytes(sum(items)) })}>
        <label className="relative">
          <Search className="absolute start-3.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-muted" />
          <input
            id="review-search"
            type="search"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('review.searchPlaceholder')}
            aria-label={t('review.searchPlaceholder')}
            className="field w-[230px] ps-9"
          />
        </label>
        <button onClick={onScanAgain} className="btn"><RefreshCw className="w-3.5 h-3.5" />{t('review.scanAgain')}</button>
      </PageHeader>

      <div className="shrink-0 px-5 space-y-3 relative z-20">
        <div className="grid grid-cols-3 gap-3" role="group" aria-label={t('review.safetyLevel')}>
          {LEVELS.map(l => {
            const list = matching.filter(i => i.status === l.id);
            const picked = list.filter(i => selectedIds.has(i.id));
            const on = level === l.id;
            const total = sum(list);
            return (
              <button
                key={l.id}
                aria-pressed={on}
                onClick={() => setLevel(on ? ALL : l.id)}
                className={`glass h-[78px] rounded-[26px] ps-3.5 pe-4 flex items-center gap-3 text-start min-w-0 transition
                  ${on ? 'outline-[2.5px] outline-current outline-offset-2' : ''} ${on ? l.text : ''}`}
                style={{ background: `linear-gradient(120deg, color-mix(in srgb, ${l.color} 32%, transparent), color-mix(in srgb, ${l.color} 11%, transparent))` }}
              >
                <Orb level={total > 0 ? sum(picked) / total : 0} color={l.color} />
                <span className="min-w-0">
                  <span className={`block text-[13px] font-semibold ${l.text}`}>{t(l.label)}</span>
                  <span className="block text-[22px] leading-[1.12] font-bold tracking-tight truncate text-on-surface">{formatBytes(total)}</span>
                  <span className="block text-xs text-muted truncate">{t('review.selectedOf', { done: num(picked.length), total: num(list.length) })}</span>
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {tools.length > 1 && (
            <div className="flex items-center gap-[3px] p-[2px] rounded-full bg-fill" role="group" aria-label={t('review.tool')}>
              <button
                aria-pressed={tool === ALL}
                onClick={() => setTool(ALL)}
                className={`h-[30px] px-3 rounded-full text-xs font-semibold ${tool === ALL ? 'bg-segment shadow-sm' : 'hover:bg-fill'}`}
              >
                {t('review.all')}
              </button>
              {shownTools.map(x => {
                const def = moduleDef(x.id);
                const Icon = def?.icon ?? ListChecks;
                const on = tool === x.id;
                const label = `${toolName(x.id)}, ${formatBytes(x.size)}`;
                return (
                  <button
                    key={x.id}
                    aria-pressed={on}
                    aria-label={label}
                    title={label}
                    onClick={() => setTool(on ? ALL : x.id)}
                    className={`h-[30px] rounded-full flex items-center gap-1.5 text-xs font-semibold transition
                      ${on ? 'bg-segment shadow-sm ps-[3px] pe-3' : `px-[3px] hover:bg-fill ${tool === ALL ? '' : 'opacity-55 hover:opacity-100'}`}`}
                  >
                    <span className="w-6 h-6 rounded-full grid place-items-center text-white" style={{ background: tileColor(def?.color ?? 'currentColor') }}>
                      <Icon className="w-[13px] h-[13px]" />
                    </span>
                    {on && <span className="max-w-[120px] truncate">{toolName(x.id)}</span>}
                  </button>
                );
              })}
            </div>
          )}
          {moreTools.length > 0 && (
            <Dropdown
              label={t('review.moreTools', { n: num(moreTools.length) })}
              value={moreSelected ? tool : ALL}
              isSet={moreSelected}
              text={moreSelected ? toolName(tool) : `+${num(moreTools.length)}`}
              options={[
                { id: ALL, label: t('review.allTools') },
                ...moreTools.map(x => ({ id: x.id, label: toolName(x.id), note: formatBytes(x.size) })),
              ]}
              onChange={setTool}
            />
          )}
          <span className="flex-1" />
          {groups.length > 1 && (
            <Dropdown
              label={t('review.group')} value={group} isSet={group !== ALL} onChange={setGroup}
              options={[
                { id: ALL, label: t('review.allGroups') },
                ...groups.map(([g, list]) => ({ id: g, label: td(`group.${g}`, g), note: formatBytes(sum(list)) })),
              ]}
            />
          )}
          {types.length > 1 && (
            <Dropdown
              label={t('review.type')} value={type} isSet={type !== ALL} onChange={setType}
              options={[
                { id: ALL, label: t('review.allTypes') },
                ...types.map(([x, list]) => ({ id: x, label: x, note: formatBytes(sum(list)) })),
              ]}
            />
          )}
          <Dropdown
            label={t('review.activity')} value={age} isSet={age !== ALL} onChange={setAge} options={ageOptions}
            text={age === ALL ? undefined : age === '365' ? t('review.overYear') : t('review.over', { n: age })}
          />
        </div>

        <div className="flex items-center gap-4 h-8 px-1 text-xs text-muted">
          <span className="flex-1 truncate" aria-live="polite">
            {tn('review.shownCount', visible.length, { size: formatBytes(sum(visible)) })}
          </span>
          {scan.error && <span className="text-error truncate">{t('review.scanFailed', { error: scan.error })}</span>}
          {filtered && <button onClick={clearFilters} className="link">{t('review.clearFilters')}</button>}
          {selectable.length > 0 && (
            <button onClick={() => select(selectable.map(i => i.id), !allShown)} className="link">
              {allShown ? t('review.clearShown') : t('review.selectShown')}
            </button>
          )}
          <Dropdown<SortKey> label={t('review.sort')} value={sortKey} isSet={sortKey !== 'size'} onChange={setSortKey} options={sortOptions} />
        </div>
      </div>

      <div className="flex-1 min-h-0 relative">
        <div className="fade-list absolute inset-0 overflow-y-auto px-3 pt-2 pb-24">
          {visible.length === 0 && <p className="py-14 text-center text-sm text-muted">{t('review.noMatch')}</p>}
          <ul className="space-y-1">
            {visible.map(item => {
              const on = selectedIds.has(item.id);
              const open = expanded.has(item.id);
              const l = levelOf(item.status);
              const name = baseName(item.path);
              const parent = isToolItem(item) ? undefined : item.path.split('/').filter(Boolean).slice(-2, -1)[0];
              return (
                <li
                  key={item.id}
                  onClick={() => toggle(item)}
                  className={`group rounded-[18px] px-3 py-2 flex items-start gap-3 transition-colors ${on ? '' : 'hover:bg-card'}`}
                  style={on ? { background: `color-mix(in srgb, ${l.color} 14%, transparent)` } : undefined}
                >
                  <span className="h-[38px] grid place-items-center">
                    <Checkbox
                      checked={on} disabled={!!item.blocked_by} onChange={() => toggle(item)}
                      label={t('review.select', { path: item.path })}
                    />
                  </span>
                  <BrandTile item={item} />
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 min-w-0">
                      <span className="text-sm font-semibold truncate" dir="ltr" title={item.path}>
                        {parent && <span className="font-normal text-muted">{parent} / </span>}{name}
                      </span>
                      <span
                        className={`flex items-center gap-1 text-[11px] font-semibold px-2 py-px rounded-full whitespace-nowrap ${l.text}`}
                        style={{ background: `color-mix(in srgb, ${l.color} 18%, transparent)` }}
                      >
                        {item.status === 'DANGER' && <AlertTriangle className="w-3 h-3" />}
                        {t(l.label)}
                      </span>
                    </div>
                    <div className="text-xs text-muted truncate rtl:text-end" dir="ltr" title={item.path}>{tildePath(item.path)}</div>
                    {item.blocked_by && (
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs font-medium text-error">
                        <Lock className="w-3 h-3" /> {t('review.closeToRemove', { app: item.blocked_by })}
                      </p>
                    )}
                    {open && <p className="selectable mt-1.5 text-xs leading-relaxed">{item.description}</p>}
                  </div>

                  <div className="w-[150px] shrink-0 self-center text-xs text-muted relative">
                    <div className="group-hover:opacity-0 group-focus-within:opacity-0 transition-opacity">
                      <div className="truncate">{item.type}</div>
                      {item.last_active !== null && <div className="truncate">{formatAge(item.last_active, nowMs, { t, tn })}</div>}
                    </div>
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="absolute inset-y-0 end-0 flex items-center gap-1 opacity-0 group-hover:opacity-100 group-focus-within:opacity-100 transition-opacity text-on-surface"
                    >
                      {!isToolItem(item) && (
                        <button
                          onClick={() => { invoke('reveal_item', { id: item.id }).catch(() => undefined); }}
                          title={t('review.showInFinder')} aria-label={t('review.showInFinder')}
                          className="p-2 rounded-full hover:bg-fill"
                        >
                          <FolderSearch className="w-4 h-4" />
                        </button>
                      )}
                      <button
                        onClick={() => { onIgnore(item.path); scan.drop(item.id); }}
                        title={t('review.neverShow')} aria-label={t('review.neverShow')}
                        className="p-2 rounded-full hover:bg-fill"
                      >
                        <EyeOff className="w-4 h-4" />
                      </button>
                      <button
                        onClick={() => setExpanded(prev => {
                          const next = new Set(prev);
                          if (!next.delete(item.id)) next.add(item.id);
                          return next;
                        })}
                        aria-expanded={open}
                        title={open ? t('review.lessDetail') : t('review.moreDetail')}
                        aria-label={open ? t('review.lessDetail') : t('review.moreDetail')}
                        className="p-2 rounded-full hover:bg-fill"
                      >
                        <ChevronDown className={`w-4 h-4 transition-transform ${open ? 'rotate-180' : ''}`} />
                      </button>
                    </div>
                  </div>

                  <div className="w-[112px] shrink-0 self-center flex flex-col items-end gap-1.5">
                    <span className="text-[15px] font-bold tracking-tight whitespace-nowrap">{formatBytes(item.size_bytes)}</span>
                    <span aria-hidden className="w-full h-1.5 rounded-full bg-fill flex justify-end">
                      <span className="h-full rounded-full" style={{ width: `${barWidth(item.size_bytes, maxSize)}%`, background: l.color }} />
                    </span>
                  </div>
                </li>
              );
            })}
          </ul>
        </div>

        <aside
          aria-label={t('review.selectionActions')}
          className="glass absolute inset-x-3.5 bottom-3.5 rounded-[29px] ps-[22px] pe-2.5 py-2.5 flex items-center gap-2.5"
        >
          <div className="flex-1 min-w-0" aria-live="polite">
            <div className="text-[15px] font-semibold truncate">
              {selected.length > 0 ? t('review.bytesSelected', { size: formatBytes(sum(selected)) }) : t('review.nothingSelected')}
            </div>
            <div className="text-xs text-muted truncate">
              {selected.length === 0 ? t('review.selectHint')
                : forGood === selected.length ? tn('review.goodbye', selected.length)
                : forGood === 0 ? tn('review.toTrash', selected.length)
                : tn('review.mixed', selected.length, { permanent: num(forGood) })}
              {hiddenSelected > 0 && `. ${tn('review.hiddenSelected', hiddenSelected)}`}
            </div>
          </div>
          <button onClick={() => select(items.filter(isAutoSelectable).map(i => i.id), true)} className="btn h-[38px]">
            {t('review.selectSafe')}
          </button>
          <button onClick={() => onConfirmingChange(true)} disabled={selected.length === 0} className="btn btn-primary h-[38px]">
            <Trash2 className="w-4 h-4" />
            {t('review.remove')}
          </button>
        </aside>
      </div>

      {confirming && selected.length > 0 && (
        <ConfirmSheet
          items={selected}
          deleteMode={deleteMode}
          onCancel={() => onConfirmingChange(false)}
          onConfirm={() => { onConfirmingChange(false); onStartCleaning(selected); }}
        />
      )}
    </>
  );
}
