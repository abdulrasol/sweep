import { useState } from 'react';
import { FolderOpen, Home, Loader2 } from 'lucide-react';
import { invoke, formatBytes } from '../lib/tauri';
import { formatAge } from '../lib/age';
import { baseName as fileName, parentPath, tildePath } from '../lib/paths';
import { useI18n, type MessageKey } from '../i18n';
import { Checkbox, PageHeader, Segmented } from '../components/ui';
import TrashBar from '../components/TrashBar';

interface LargeFilesViewProps {
  /** The folder chosen on the Scan screen, offered as a shortcut. */
  scanPath: string;
  ignoredPaths: string[];
  onStartCleaning: (items: CleanupItem[]) => void;
}

type Mode = 'large' | 'duplicates';

const MODES: { id: Mode; label: MessageKey; command: string; sizes: number[]; defaultMb: number; intro: MessageKey }[] = [
  {
    id: 'large',
    label: 'large.large',
    command: 'find_large_files',
    sizes: [100, 250, 500, 1000, 2000],
    defaultMb: 500,
    intro: 'large.introLarge',
  },
  {
    id: 'duplicates',
    label: 'large.duplicates',
    command: 'find_duplicates',
    sizes: [10, 50, 100, 250, 500],
    defaultMb: 50,
    intro: 'large.introDup',
  },
];

const sizeLabel = (mb: number) => (mb >= 1000 ? `${mb / 1000} GB` : `${mb} MB`);

export default function LargeFilesView({ scanPath, ignoredPaths, onStartCleaning }: LargeFilesViewProps) {
  const { t, tn } = useI18n();
  const [mode, setMode] = useState<Mode>('large');
  // An empty folder means the home folder; the backend resolves it.
  const [folder, setFolder] = useState('');
  const [minMb, setMinMb] = useState(500);
  const [files, setFiles] = useState<CleanupItem[] | null>(null);
  const [groups, setGroups] = useState<DuplicateGroup[] | null>(null);
  const [searchedFolder, setSearchedFolder] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());

  const current = MODES.find(m => m.id === mode) ?? MODES[0];

  const reset = () => {
    setFiles(null);
    setGroups(null);
    setSelected(new Set());
    setError(null);
  };

  const switchMode = (next: Mode) => {
    if (busy || next === mode) return;
    const def = MODES.find(m => m.id === next) ?? MODES[0];
    setMode(next);
    setMinMb(def.defaultMb);
    reset();
  };

  const search = async () => {
    setBusy(true);
    reset();
    try {
      const args = { path: folder, minMb, ignoredPaths };
      if (mode === 'large') {
        setFiles(await invoke<CleanupItem[]>(current.command, args));
      } else {
        setGroups(await invoke<DuplicateGroup[]>(current.command, args));
      }
      setSearchedFolder(folder);
    } catch (err) {
      const message = typeof err === 'string' ? err : String(err);
      if (message !== 'Search cancelled.') setError(message);
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    invoke('cancel_scan').catch(() => {});
  };

  const chooseFolder = async () => {
    try {
      const chosen = await invoke<string | null>('select_directory');
      if (chosen) setFolder(chosen);
    } catch {
      // The dialog was closed or failed; keep the current folder.
    }
  };

  const toggle = (id: string) =>
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const reveal = (id: string) => {
    invoke('reveal_item', { id }).catch(() => {});
  };

  /** Select every copy except the oldest one of each set. */
  const selectExtras = () => {
    setSelected(new Set((groups ?? []).flatMap(g => g.items.slice(1).map(i => i.id))));
  };

  /** The last unselected copy of a set cannot be selected: one copy always stays. */
  const isLastCopy = (group: DuplicateGroup, item: CleanupItem) =>
    !selected.has(item.id) && group.items.every(other => other.id === item.id || selected.has(other.id));

  const flat = mode === 'large' ? files ?? [] : (groups ?? []).flatMap(g => g.items);
  const chosen = flat.filter(i => selected.has(i.id));
  const chosenBytes = chosen.reduce((sum, i) => sum + i.size_bytes, 0);
  const nowMs = Date.now();
  const where = searchedFolder ? tildePath(searchedFolder) : t('large.yourHome');
  const wastedTotal = (groups ?? []).reduce((sum, g) => sum + g.wasted, 0);

  const renderRow = (item: CleanupItem, lastCopy: boolean) => (
    <li key={item.id} className="flex items-center gap-3 px-5 py-3">
      <span title={lastCopy ? t('large.keepOne') : undefined} className="flex">
        <Checkbox
          checked={selected.has(item.id)}
          disabled={lastCopy}
          onChange={() => toggle(item.id)}
          label={t('large.select', { name: fileName(item.path) })}
        />
      </span>
      <div className="min-w-0 flex-1">
        <div className="flex items-center gap-2 min-w-0">
          <span className="text-sm font-medium truncate" title={item.path}><bdi dir="ltr">{fileName(item.path)}</bdi></span>
          <span className="text-[11px] px-1.5 py-0.5 rounded bg-fill text-muted shrink-0">{item.file_type}</span>
        </div>
        <div className="text-xs text-muted truncate font-mono rtl:text-end" dir="ltr" title={item.path}>{parentPath(item.path)}</div>
        {item.last_active !== null && (
          <div className="text-[11px] text-muted">{t('large.modified', { age: formatAge(item.last_active, nowMs, { t, tn }) })}</div>
        )}
        {item.description.includes('syncs to the cloud') && (
          <div className="text-[11px] text-warning">{t('large.cloud')}</div>
        )}
      </div>
      <button onClick={() => reveal(item.id)} className="link shrink-0">
        {t('large.showInFinder')}
      </button>
      <span className="w-24 text-end text-sm tabular-nums shrink-0">{formatBytes(item.size_bytes)}</span>
    </li>
  );

  return (
    <>
    <PageHeader title={t('large.title')} subtitle={t('large.trashNote')}>
      <Segmented
        label={t('large.title')} value={mode} onChange={switchMode} disabled={busy}
        options={MODES.map(m => ({ id: m.id, label: t(m.label) }))}
      />
    </PageHeader>
    <div className="flex-1 overflow-y-auto px-5 pb-5 space-y-4">
      <p className="text-[13px] text-muted">{t(current.intro)}</p>

      <section className="card p-4 space-y-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-xs text-muted me-1">{t('large.searchIn')}</span>
          <button
            onClick={() => setFolder('')}
            className={`btn ${folder === '' ? 'text-accent font-bold' : ''}`}
          >
            <Home className="w-3.5 h-3.5" /> {t('large.home')}
          </button>
          {scanPath && (
            <button
              onClick={() => setFolder(scanPath)}
              title={scanPath}
              className={`btn ${folder === scanPath ? 'text-accent font-bold' : ''}`}
            >
              {t('large.scanFolder')}
            </button>
          )}
          <button
            onClick={chooseFolder}
            className="btn"
          >
            <FolderOpen className="w-3.5 h-3.5" /> {t('large.chooseFolder')}
          </button>
        </div>
        {folder !== '' && folder !== scanPath && (
          <p className="text-xs text-muted font-mono truncate rtl:text-end" dir="ltr" title={folder}>{tildePath(folder)}</p>
        )}

        <div className="flex flex-wrap items-center gap-3">
          <label className="flex items-center gap-2 text-sm text-muted">
            {mode === 'large' ? t('large.biggerThan') : t('large.filesBiggerThan')}
            <select
              value={minMb}
              onChange={(e) => setMinMb(Number(e.target.value))}
              className="field"
            >
              {current.sizes.map(mb => (
                <option key={mb} value={mb}>{sizeLabel(mb)}</option>
              ))}
            </select>
          </label>
          {busy ? (
            <>
              <span className="flex items-center gap-2 text-sm text-muted">
                <Loader2 className="w-4 h-4 animate-spin" /> {mode === 'large' ? t('large.searching') : t('large.searchingDup')}
              </span>
              <button onClick={cancel} className="btn">
                {t('large.cancel')}
              </button>
            </>
          ) : (
            <button
              onClick={search}
              className="btn btn-primary"
            >
              {mode === 'large' ? t('large.findLarge') : t('large.findDup')}
            </button>
          )}
        </div>
        <p className="text-xs text-muted">
          {t('large.skipped')}
        </p>
      </section>

      {error && <p className="text-sm text-error">{error}</p>}

      {mode === 'large' && files !== null && files.length === 0 && (
        <p className="text-sm text-muted">{t('large.noneLarge', { size: sizeLabel(minMb), where })}</p>
      )}
      {mode === 'duplicates' && groups !== null && groups.length === 0 && (
        <p className="text-sm text-muted">{t('large.noneDup', { size: sizeLabel(minMb), where })}</p>
      )}

      {mode === 'large' && files !== null && files.length > 0 && (
        <section className="card overflow-hidden">
          <div className="px-5 py-3 border-b border-outline text-sm text-muted tabular-nums">
            {tn('large.fileCount', files.length, { where, size: formatBytes(files.reduce((s, i) => s + i.size_bytes, 0)) })}
          </div>
          <ul className="divide-y divide-outline">{files.map(item => renderRow(item, false))}</ul>
        </section>
      )}

      {mode === 'duplicates' && groups !== null && groups.length > 0 && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-sm text-muted tabular-nums">
              {tn('large.setCount', groups.length, { where, size: formatBytes(wastedTotal) })}
            </p>
            <button
              onClick={selectExtras}
              className="btn"
            >
              {t('large.keepOldest')}
            </button>
          </div>
          {groups.map(group => (
            <section key={group.items[0].id} className="card overflow-hidden">
              <div className="px-5 py-3 border-b border-outline text-sm text-muted tabular-nums">
                {t('large.copies', { n: group.items.length, each: formatBytes(group.size_each), wasted: formatBytes(group.wasted) })}
              </div>
              <ul className="divide-y divide-outline">
                {group.items.map(item => renderRow(item, isLastCopy(group, item)))}
              </ul>
            </section>
          ))}
        </>
      )}

    </div>
    {chosen.length > 0 && (
      <div className="shrink-0 px-3.5 pb-3.5">
        <TrashBar
          title={tn('large.selected', chosen.length)}
          note={t('large.selectedNote', { size: formatBytes(chosenBytes) })}
          prompt={t('large.typeDelete')}
          action={t('large.moveToTrash')}
          onConfirm={() => onStartCleaning(chosen)}
        />
      </div>
    )}
    </>
  );
}
