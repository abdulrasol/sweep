import { useState, useEffect, useCallback } from 'react';
import { FolderOpen, ScanSearch } from 'lucide-react';
import { invoke } from '../lib/tauri';
import { PROJECT_MODULES, GLOBAL_MODULES, type ModuleDef } from '../lib/modules';
import { tileColor } from '../lib/brands';
import { useI18n } from '../i18n';
import { PageHeader, SwitchKnob } from '../components/ui';

interface ScanViewProps {
  initialPath: string;
  initialModules: string[];
  onScan: (path: string, modules: string[]) => void;
}

const ALL_MODULES = [...PROJECT_MODULES, ...GLOBAL_MODULES];
const AVAILABLE_IDS = ALL_MODULES.filter(m => !m.soon).map(m => m.id);

function ModuleRow({ mod, on, onToggle }: { mod: ModuleDef; on: boolean; onToggle: () => void }) {
  const { t, td } = useI18n();
  const Icon = mod.icon;
  return (
    <button
      role="switch"
      aria-checked={on}
      disabled={mod.soon}
      onClick={onToggle}
      className="w-full text-start flex items-start gap-3 px-3 py-2.5 rounded-xl hover:bg-card transition-colors disabled:opacity-55 disabled:cursor-not-allowed"
    >
      <span
        className={`w-8 h-8 rounded-[10px] grid place-items-center shrink-0 text-white transition-opacity ${on || mod.soon ? '' : 'opacity-45'}`}
        style={{ background: tileColor(mod.color) }}
      >
        <Icon className="w-[18px] h-[18px]" />
      </span>
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-2">
          <span className="text-[13px] font-semibold truncate">{td(`module.${mod.id}.title`, mod.title)}</span>
          {mod.review && !mod.soon && (
            <span title={t('scan.reviewBadgeTitle')} className="text-[11px] font-semibold px-2 rounded-full bg-warning/15 text-warning">{t('scan.reviewBadge')}</span>
          )}
          {mod.soon && <span className="text-[11px] px-2 rounded-full bg-fill">{t('scan.comingLater')}</span>}
        </span>
        <span className="block mt-0.5 text-xs text-muted leading-snug">{td(`module.${mod.id}.desc`, mod.description)}</span>
      </span>
      {!mod.soon && (
        <span className={`mt-1 w-[46px] h-[22px] shrink-0 rounded-full p-0.5 transition-colors ${on ? 'bg-primary' : 'bg-muted'}`} aria-hidden>
          <SwitchKnob on={on} />
        </span>
      )}
    </button>
  );
}

export default function ScanView({ initialPath, initialModules, onScan }: ScanViewProps) {
  const { t, tn } = useI18n();
  const [path, setPath] = useState(initialPath);
  const [enabled, setEnabled] = useState<Set<string>>(new Set(initialModules.filter(id => AVAILABLE_IDS.includes(id))));
  const [pickError, setPickError] = useState<string | null>(null);
  const [fdaStatus, setFdaStatus] = useState<string>('unknown');

  const checkAccess = useCallback(async () => {
    try {
      setFdaStatus(await invoke<string>('check_full_disk_access'));
    } catch {
      setFdaStatus('unknown');
    }
  }, []);

  useEffect(() => {
    if (initialPath) setPath(initialPath);
  }, [initialPath]);

  useEffect(() => {
    checkAccess();
    // Re-check when the window regains focus, so the card disappears after access is granted.
    window.addEventListener('focus', checkAccess);
    return () => window.removeEventListener('focus', checkAccess);
  }, [checkAccess]);

  const chooseFolder = async () => {
    try {
      const selected = await invoke<string | null>('select_directory');
      if (selected) setPath(selected);
      setPickError(null);
    } catch (err) {
      setPickError(String(err));
    }
  };

  const toggle = (id: string) =>
    setEnabled(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const allOn = enabled.size === AVAILABLE_IDS.length;
  const canScan = enabled.size > 0 && path.trim() !== '';

  const section = (title: string, hint: string, list: ModuleDef[]) => (
    <section className="space-y-2">
      <div className="px-1">
        <h2 className="text-[13px] font-semibold">{title}</h2>
        <p className="text-xs text-muted">{hint}</p>
      </div>
      <div className="card p-1.5 grid grid-cols-2 gap-x-1.5">
        {list.map(m => <ModuleRow key={m.id} mod={m} on={enabled.has(m.id)} onToggle={() => toggle(m.id)} />)}
      </div>
    </section>
  );

  return (
    <>
      <PageHeader title={t('scan.pageTitle')} subtitle={t('scan.pageHint')} />
      <div className="flex-1 min-h-0 relative">
        <div className="fade-list absolute inset-0 overflow-y-auto px-5 pt-1 pb-24 space-y-5">
          {fdaStatus === 'missing' && (
            <section className="card p-4 space-y-3" style={{ background: 'color-mix(in srgb, #f5a524 14%, transparent)' }}>
              <div className="space-y-1">
                <h2 className="text-[13px] font-semibold">{t('scan.fdaTitle')}</h2>
                <p className="text-xs leading-relaxed">{t('scan.fdaBody')}</p>
              </div>
              <div className="flex flex-wrap gap-2">
                <button onClick={() => { invoke('open_privacy_settings').catch(() => {}); }} className="btn">{t('scan.openPrivacy')}</button>
                <button onClick={checkAccess} className="btn">{t('scan.checkAgain')}</button>
              </div>
            </section>
          )}

          <section className="card px-4 py-3 flex items-center gap-3">
            <FolderOpen className="w-6 h-6 text-accent shrink-0" strokeWidth={1.6} />
            <div className="flex-1 min-w-0 space-y-1.5">
              <label htmlFor="scan-path" className="block text-[13px] font-semibold">{t('scan.projectsFolder')}</label>
              <input
                id="scan-path"
                value={path}
                onChange={(e) => setPath(e.target.value)}
                placeholder="/Users/you/Projects"
                spellCheck={false}
                dir="ltr"
                className="field w-full font-mono text-xs"
              />
              {pickError && <p className="text-xs text-error">{t('scan.pickError', { error: pickError })}</p>}
            </div>
            <button onClick={chooseFolder} className="btn self-end">{t('scan.choose')}</button>
          </section>

          {section(t('scan.inProjects'), t('scan.inProjectsHint'), PROJECT_MODULES)}
          {section(t('scan.onThisMac'), t('scan.onThisMacHint'), GLOBAL_MODULES)}
        </div>

        <footer className="glass absolute inset-x-3.5 bottom-3.5 rounded-[29px] ps-[22px] pe-2.5 py-2.5 flex items-center gap-4">
          <span className="text-[13px] text-muted">{tn('scan.toolsOn', enabled.size)}</span>
          <button onClick={() => setEnabled(allOn ? new Set() : new Set(AVAILABLE_IDS))} className="link">
            {allOn ? t('scan.allOff') : t('scan.allOn')}
          </button>
          <button
            onClick={() => onScan(path.trim(), Array.from(enabled))}
            disabled={!canScan}
            className="btn btn-primary h-[38px] px-6 ms-auto"
          >
            <ScanSearch className="w-4 h-4" />
            {t('scan.scan')}
          </button>
        </footer>
      </div>
    </>
  );
}
