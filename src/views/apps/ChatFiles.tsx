import { useCallback, useEffect, useRef, useState } from 'react';
import { File, FileText, Film, Image, Loader2, Music, type LucideIcon } from 'lucide-react';
import { invoke, formatBytes } from '../../lib/tauri';
import { formatAge } from '../../lib/age';
import { baseName, ltr } from '../../lib/paths';
import { useI18n } from '../../i18n';
import { Checkbox, Dropdown, Segmented } from '../../components/ui';
import Thumbnail from '../../components/Thumbnail';
import TrashBar from '../../components/TrashBar';
import LoadError from './LoadError';

const ICONS: Record<ChatFileKind, LucideIcon> = { Video: Film, Photo: Image, Document: FileText, Audio: Music, Other: File };
type Age = '0' | '90' | '180' | '365';

interface ChatFilesProps {
  app: 'whatsapp' | 'telegram';
  onStartCleaning: (items: CleanupItem[]) => void;
}

/** Photos, videos and documents of one chat app, the largest first. */
export default function ChatFiles({ app, onStartCleaning }: ChatFilesProps) {
  const { t, tn, num } = useI18n();
  const [files, setFiles] = useState<ChatFiles | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [kind, setKind] = useState<ChatFileKind | null>(null);
  const [age, setAge] = useState<Age>('0');
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const latest = useRef(0);

  const load = useCallback(async () => {
    const run = ++latest.current;
    setFiles(null);
    setError(null);
    setSelected(new Set());
    try {
      const result = await invoke<ChatFiles>('list_chat_files', { app, olderThanDays: Number(age) });
      if (run === latest.current) setFiles(result);
    } catch (err) {
      if (run === latest.current) setError(String(err));
    }
  }, [app, age]);

  useEffect(() => {
    load();
    return () => {
      latest.current++;
      invoke('cancel_scan').catch(() => undefined);
    };
  }, [load]);

  const intro = <p className="text-[13px] text-muted">{t(app === 'whatsapp' ? 'chat.introWhatsapp' : 'chat.introTelegram')}</p>;

  if (error) return <div className="flex-1 px-5 space-y-4">{intro}<LoadError error={error} onRetry={load} /></div>;
  if (!files) {
    return (
      <div className="flex-1 px-5 space-y-4" aria-live="polite">
        {intro}
        <p className="flex items-center gap-2 text-sm text-muted"><Loader2 className="w-4 h-4 animate-spin" />{t('chat.loading')}</p>
      </div>
    );
  }
  if (!files.found) {
    return <p className="flex-1 px-5 text-sm text-muted">{t(app === 'whatsapp' ? 'chat.notFoundWhatsapp' : 'chat.notFoundTelegram')}</p>;
  }

  const shownKind = kind ?? files.kinds.find(k => k.count > 0)?.kind ?? 'Video';
  const total = files.kinds.find(k => k.kind === shownKind) ?? { count: 0, bytes: 0 };
  const shown = files.items.filter(i => i.file_type === shownKind);
  const chosen = files.items.filter(i => selected.has(i.id));
  const allShown = shown.length > 0 && shown.every(i => selected.has(i.id));
  const nowMs = Date.now();

  const toggle = (id: string) =>
    setSelected(prev => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  const look = (item: CleanupItem) => {
    invoke('quick_look_item', { id: item.id }).catch(() => undefined);
  };

  const Icon = ICONS[shownKind];
  const pictures = shownKind === 'Photo' || shownKind === 'Video';

  return (
    <>
      <div className="flex-1 overflow-y-auto px-5 pb-5 space-y-4">
        {intro}
        <div className="flex flex-wrap items-center gap-2.5">
          <Segmented<ChatFileKind>
            label={t('chat.kind')} value={shownKind} onChange={setKind}
            options={files.kinds.map(k => ({ id: k.kind, label: t(`chat.${k.kind}`) }))}
          />
          <Dropdown<Age>
            label={t('chat.age')} value={age} onChange={setAge} isSet={age !== '0'}
            options={[
              { id: '0', label: t('chat.anyAge') },
              { id: '90', label: tn('chat.months', 3) },
              { id: '180', label: tn('chat.months', 6) },
              { id: '365', label: t('chat.year') },
            ]}
          />
        </div>
        <div className="flex items-center justify-between gap-3 min-h-5">
          <p className="text-sm text-muted tabular-nums">
            {tn('chat.total', total.count, { size: formatBytes(total.bytes) })}
            {shown.length < total.count && t('chat.largest', { n: num(shown.length) })}
          </p>
          {shown.length > 0 && !allShown && (
            <button className="link" onClick={() => setSelected(prev => new Set([...prev, ...shown.map(i => i.id)]))}>
              {t('chat.selectShown')}
            </button>
          )}
        </div>

        {shown.length === 0 && <p className="text-sm text-muted">{t('chat.none')}</p>}

        {pictures && shown.length > 0 && (
          <ul className="grid gap-3" style={{ gridTemplateColumns: 'repeat(auto-fill, minmax(148px, 1fr))' }}>
            {shown.map(item => (
              <li key={item.id} className={`card relative overflow-hidden ${selected.has(item.id) ? 'ring-2 ring-primary' : ''}`}>
                <button
                  onClick={() => look(item)}
                  title={baseName(item.path)}
                  aria-label={t('chat.quickLook', { name: ltr(baseName(item.path)) })}
                  className="block w-full text-start"
                >
                  <Thumbnail id={item.id} className="w-full aspect-square bg-fill text-muted" fallback={<Icon className="w-7 h-7" />} />
                  <span className="block px-2.5 py-2 text-xs">
                    <span className="block font-semibold tabular-nums">{formatBytes(item.size_bytes)}</span>
                    {item.last_active !== null && (
                      <span className="block text-muted truncate">{formatAge(item.last_active, nowMs, { t, tn })}</span>
                    )}
                  </span>
                </button>
                <span className="absolute top-1.5 start-1.5 p-1 flex rounded-[10px] bg-black/45">
                  <Checkbox checked={selected.has(item.id)} onChange={() => toggle(item.id)} label={t('large.select', { name: ltr(baseName(item.path)) })} />
                </span>
              </li>
            ))}
          </ul>
        )}

        {!pictures && shown.length > 0 && (
          <ul className="card divide-y divide-outline overflow-hidden">
            {shown.map(item => (
              <li key={item.id} className="flex items-center gap-3 px-4 py-2.5">
                <Checkbox checked={selected.has(item.id)} onChange={() => toggle(item.id)} label={t('large.select', { name: ltr(baseName(item.path)) })} />
                <Thumbnail id={item.id} className="w-9 h-9 rounded-lg bg-fill text-muted shrink-0" fallback={<Icon className="w-4 h-4" />} />
                <button
                  onClick={() => look(item)}
                  aria-label={t('chat.quickLook', { name: ltr(baseName(item.path)) })}
                  className="flex-1 min-w-0 text-start"
                >
                  <span className="block text-sm font-medium truncate" title={baseName(item.path)}>{ltr(baseName(item.path))}</span>
                  {item.last_active !== null && (
                    <span className="block text-xs text-muted">{formatAge(item.last_active, nowMs, { t, tn })}</span>
                  )}
                </button>
                <button onClick={() => invoke('reveal_item', { id: item.id }).catch(() => undefined)} className="link shrink-0">
                  {t('large.showInFinder')}
                </button>
                <span className="w-20 text-end text-sm tabular-nums shrink-0">{formatBytes(item.size_bytes)}</span>
              </li>
            ))}
          </ul>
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
