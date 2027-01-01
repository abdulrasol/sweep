import { ScanSearch, ListChecks, HardDrive, History, FileSearch, Orbit, MessagesSquare, PackageX, type LucideIcon } from 'lucide-react';
import { formatBytes } from '../lib/tauri';
import { useI18n, type MessageKey } from '../i18n';

interface SidebarProps {
  activeView: View;
  onNavigate: (view: View) => void;
  /** True while a cleanup runs: navigation waits until it stops. */
  locked: boolean;
  sysInfo: SystemInfo | null;
  /** Items the last scan found, or null before a scan. */
  foundCount: number | null;
}

interface NavItem { id: View; label: MessageKey; icon: LucideIcon }

const SECTIONS: { title: MessageKey; items: NavItem[] }[] = [
  {
    title: 'nav.cleanUp',
    items: [
      { id: 'scan', label: 'nav.scan', icon: ScanSearch },
      { id: 'review', label: 'nav.review', icon: ListChecks },
    ],
  },
  {
    title: 'nav.explore',
    items: [
      { id: 'large', label: 'nav.large', icon: FileSearch },
      { id: 'chats', label: 'nav.chats', icon: MessagesSquare },
      { id: 'uninstall', label: 'nav.uninstall', icon: PackageX },
      { id: 'map', label: 'nav.map', icon: Orbit },
      { id: 'history', label: 'nav.history', icon: History },
    ],
  },
];

export default function Sidebar({ activeView, onNavigate, locked, sysInfo, foundCount }: SidebarProps) {
  const { t, num } = useI18n();
  const usedRatio = sysInfo && sysInfo.disk_total > 0 ? 1 - sysInfo.disk_free / sysInfo.disk_total : 0;
  const lowSpace = sysInfo ? sysInfo.disk_free < 20e9 : false;
  // A cleanup is the last part of Review, so Review stays marked while it runs.
  const current = activeView === 'cleanup' ? 'review' : activeView;

  return (
    <aside className="glass w-[208px] my-2 ms-2 rounded-[20px] flex flex-col shrink-0 px-2.5 pb-2.5">
      {/* The window's close, minimize and zoom buttons sit here on macOS. */}
      <div data-tauri-drag-region className="h-4 mac:h-[46px] shrink-0" />
      <nav className="flex-1 min-h-0 overflow-y-auto space-y-4" aria-label={t('nav.main')}>
        {SECTIONS.map(section => (
          <div key={section.title}>
            <h2 className="px-2.5 pb-1 text-[11px] font-semibold text-muted">{t(section.title)}</h2>
            <ul>
              {section.items.map(item => {
                const active = current === item.id;
                return (
                  <li key={item.id}>
                    <button
                      onClick={() => onNavigate(item.id)}
                      disabled={locked && !active}
                      aria-current={active ? 'page' : undefined}
                      className={`w-full h-[34px] px-3 rounded-xl flex items-center gap-2.5 text-[13px] font-medium text-start transition-colors
                        ${active ? 'bg-primary text-white' : 'hover:bg-fill'}
                        disabled:opacity-40 disabled:cursor-not-allowed`}
                    >
                      <item.icon className="w-4 h-4 shrink-0" />
                      <span className="flex-1 truncate">{t(item.label)}</span>
                      {item.id === 'review' && foundCount !== null && (
                        <span className="text-xs opacity-85">{num(foundCount)}</span>
                      )}
                    </button>
                  </li>
                );
              })}
            </ul>
          </div>
        ))}
      </nav>

      <div className="p-2.5 space-y-1.5 text-xs text-muted">
        <div className="flex items-center gap-1.5"><HardDrive className="w-3.5 h-3.5" />{t('nav.startupDisk')}</div>
        <div className={`text-[15px] font-semibold ${lowSpace ? 'text-error' : 'text-on-surface'}`}>
          {sysInfo ? formatBytes(sysInfo.disk_free) : '–'}{t('nav.free')}
        </div>
        <div
          className="h-1.5 rounded-full bg-fill overflow-hidden"
          role="meter"
          aria-label={t('nav.diskUsed')}
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={Math.round(usedRatio * 100)}
        >
          <div
            className={`h-full rounded-full transition-[width] duration-700 ${lowSpace ? 'bg-error' : 'bg-accent'}`}
            style={{ width: `${usedRatio * 100}%` }}
          />
        </div>
        <div>{sysInfo ? t('nav.of', { size: formatBytes(sysInfo.disk_total) }) : t('nav.readingDisk')}</div>
      </div>
    </aside>
  );
}
