import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { listen } from '@tauri-apps/api/event';
import Sidebar from './components/Sidebar';
import { Sheet, ShellContext } from './components/ui';
import ScanView from './views/ScanView';
import ReviewView from './views/ReviewView';
import ExecutionView from './views/ExecutionView';
import SettingsView from './views/SettingsView';
import AboutView from './views/AboutView';
import HistoryView from './views/HistoryView';
import LargeFilesView from './views/LargeFilesView';
import ChatFilesView from './views/ChatFilesView';
import UninstallView from './views/UninstallView';
import DiskMapView from './views/DiskMapView';
import { invoke, openExternal } from './lib/tauri';
import { applyAppearance, savedAccent, savedTheme, type Theme } from './lib/appearance';
import { checkForUpdate, type UpdateState } from './lib/updates';
import { DEFAULT_SEARCH_DEPTH, isSearchDepth } from './lib/scanDepth';
import { isAutoSelectable, scanKey, useScan } from './lib/useScan';
import { useI18n } from './i18n';
import { en, type MessageKey } from './i18n/en';

const MENU_KEYS = (Object.keys(en) as MessageKey[]).filter(k => k.startsWith('menu.'));

const readJson = <T,>(key: string, fallback: T): T => {
  try {
    const saved = localStorage.getItem(key);
    return saved ? (JSON.parse(saved) as T) : fallback;
  } catch {
    return fallback;
  }
};

const readText = (key: string): string | null => {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
};

/** Read the saved search depth, falling back to the default. */
const readSearchDepth = (): number => {
  const saved = Number(readText('sweep_max_depth'));
  return isSearchDepth(saved) ? saved : DEFAULT_SEARCH_DEPTH;
};

export default function App() {
  const { t, lang } = useI18n();
  const [activeView, setActiveView] = useState<View>('scan');
  const [sheet, setSheet] = useState<'settings' | 'about' | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [sysInfo, setSysInfo] = useState<SystemInfo | null>(null);
  const [version, setVersion] = useState('');

  // Items being removed, shown in place of Review. Null when nothing has been started.
  const [cleanRun, setCleanRun] = useState<CleanupItem[] | null>(null);
  const [cleaning, setCleaning] = useState(false);

  const [scanPath, setScanPath] = useState(() => readText('sweep_path') || '');
  const [selectedModules, setSelectedModules] = useState<string[]>(() =>
    readJson('sweep_modules', ['flutter', 'node', 'rust', 'xcode']),
  );
  const [ignoredPaths, setIgnoredPaths] = useState<string[]>(() => readJson('sweep_ignored', []));
  const [maxDepth, setMaxDepth] = useState<number>(readSearchDepth);
  const [accent, setAccent] = useState(savedAccent);
  const [theme, setTheme] = useState<Theme>(savedTheme);
  const [menuBar, setMenuBar] = useState(() => readText('sweep_menu_bar') !== 'off');
  const [autoUpdateCheck, setAutoUpdateCheck] = useState(() => readText('sweep_auto_update_check') !== 'off');
  const [update, setUpdate] = useState<UpdateState>({ kind: 'idle' });
  const launchCheckDone = useRef(false);
  const [deleteMode, setDeleteMode] = useState<'trash' | 'permanent'>(() =>
    readText('sweep_delete_mode') === 'permanent' ? 'permanent' : 'trash',
  );

  const scan = useScan(() => setActiveView(view => (view === 'review' ? 'scan' : view)));

  useEffect(() => {
    const fetchSysInfo = () =>
      invoke<SystemInfo>('get_system_info').then(setSysInfo).catch(() => undefined);
    fetchSysInfo();
    const interval = setInterval(fetchSysInfo, 3000);
    invoke<string>('get_app_version').then(setVersion).catch(() => undefined);
    return () => clearInterval(interval);
  }, []);

  useEffect(() => {
    localStorage.setItem('sweep_path', scanPath);
    localStorage.setItem('sweep_modules', JSON.stringify(selectedModules));
    localStorage.setItem('sweep_ignored', JSON.stringify(ignoredPaths));
    localStorage.setItem('sweep_accent', accent);
    localStorage.setItem('sweep_theme', theme);
    localStorage.setItem('sweep_delete_mode', deleteMode);
    localStorage.setItem('sweep_menu_bar', menuBar ? 'on' : 'off');
    localStorage.setItem('sweep_auto_update_check', autoUpdateCheck ? 'on' : 'off');
    localStorage.setItem('sweep_max_depth', String(maxDepth));
    localStorage.removeItem('sweep_auto_purge');
    localStorage.removeItem('sweep_verbose');
  }, [scanPath, selectedModules, ignoredPaths, accent, theme, deleteMode, menuBar, autoUpdateCheck, maxDepth]);

  const runUpdateCheck = useCallback(async (quiet: boolean) => {
    if (!version) return;
    if (!quiet) setUpdate({ kind: 'checking' });
    try {
      setUpdate(await checkForUpdate(version));
    } catch {
      // A failed check at launch stays silent; only a manual check reports it.
      setUpdate(quiet ? { kind: 'idle' } : { kind: 'error' });
    }
  }, [version]);

  // Check once at launch, as soon as the app version is known.
  useEffect(() => {
    if (!version || !autoUpdateCheck || launchCheckDone.current) return;
    launchCheckDone.current = true;
    runUpdateCheck(true);
  }, [version, autoUpdateCheck, runUpdateCheck]);

  useEffect(() => {
    applyAppearance(theme, accent);
    invoke('set_window_theme', { dark: theme === 'dark' }).catch(() => undefined);
  }, [accent, theme]);

  useEffect(() => {
    invoke('set_menu_bar_icon', { visible: menuBar }).catch(() => undefined);
  }, [menuBar]);

  useEffect(() => {
    const labels = Object.fromEntries(MENU_KEYS.map(k => [k, t(k)]));
    invoke('set_app_menu', { labels }).catch(() => undefined);
    // `t` changes with the language only.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  // ----- Scanning ------------------------------------------------------------------

  const request = useMemo(
    () => ({ path: scanPath, modules: selectedModules, ignoredPaths, maxDepth }),
    [scanPath, selectedModules, ignoredPaths, maxDepth],
  );
  const canScan = scanPath !== '' && selectedModules.length > 0;
  const { doneKey, scanning, scan: runScan } = scan;

  // Review scans when it has no results for the chosen folder, tools and depth.
  useEffect(() => {
    if (activeView === 'review' && canScan && !scanning && doneKey !== scanKey(request)) runScan(request);
  }, [activeView, canScan, scanning, doneKey, request, runScan]);

  const navigate = (view: View) => {
    if (cleaning) return; // Stay with the cleanup until the run stops.
    if (view !== 'cleanup') setCleanRun(null);
    setConfirming(false);
    setActiveView(view);
  };

  const scanAgain = () => {
    if (cleaning) return;
    navigate(canScan ? 'review' : 'scan');
    if (canScan) runScan(request);
  };

  const startScan = (path: string, modules: string[]) => {
    setScanPath(path);
    setSelectedModules(modules);
    // The button always scans, even when nothing about the request changed.
    scan.invalidate();
    navigate('review');
  };

  const startCleaning = (items: CleanupItem[]) => {
    setCleanRun(items);
    setActiveView('cleanup');
  };

  // ----- Menus and the menu bar panel ----------------------------------------------

  const chooseFolder = async () => {
    navigate('scan');
    const chosen = await invoke<string | null>('select_directory').catch(() => null);
    if (chosen) setScanPath(chosen);
  };

  const onShellAction = (action: string) => {
    if (action === 'open') return;
    if (action === 'toggle-theme') { setTheme(th => (th === 'dark' ? 'light' : 'dark')); return; }
    if (action === 'website') { openExternal('https://sweep.subultech.top').catch(() => undefined); return; }
    // Nothing else may change the screen in the middle of a cleanup.
    if (cleaning) return;
    if (action === 'settings') { setSheet('settings'); return; }
    if (action === 'about') { setSheet('about'); return; }
    if (action === 'updates') { setSheet('about'); runUpdateCheck(false); return; }
    setSheet(null);
    switch (action) {
      case 'scan': case 'review': case 'large': case 'chats': case 'uninstall': case 'map': case 'history':
        navigate(action);
        break;
      case 'choose-folder':
        chooseFolder();
        break;
      case 'rescan':
        scanAgain();
        break;
      case 'select-safe':
        navigate('review');
        scan.select(scan.items.filter(isAutoSelectable).map(i => i.id), true);
        break;
      case 'clear-selection':
        scan.select([...scan.selectedIds], false);
        break;
      case 'find':
        navigate('review');
        requestAnimationFrame(() => document.getElementById('review-search')?.focus());
        break;
      case 'remove-selected':
        // Opens the confirmation; nothing is removed before it is answered.
        navigate('review');
        setConfirming(scan.selectedIds.size > 0 && !scan.scanning);
        break;
    }
  };
  const latestAction = useRef(onShellAction);
  latestAction.current = onShellAction;

  useEffect(() => {
    const stop = listen<string>('shell-action', e => latestAction.current(e.payload));
    stop.catch(() => undefined);
    return () => { stop.then(off => off()).catch(() => undefined); };
  }, []);

  const shell = useMemo(
    () => ({
      openSettings: () => setSheet('settings'),
      updateVersion: update.kind === 'available' ? update.version : null,
    }),
    [update],
  );

  const renderView = () => {
    switch (activeView) {
      case 'scan':
        return <ScanView initialPath={scanPath} initialModules={selectedModules} onScan={startScan} />;
      case 'cleanup':
        if (cleanRun) {
          return (
            <ExecutionView
              items={cleanRun}
              deleteMode={deleteMode}
              onRunningChange={setCleaning}
              onRemoved={scan.drop}
              onBack={() => navigate('review')}
              onScanAgain={scanAgain}
            />
          );
        }
        return null;
      case 'review':
        return (
          <ReviewView
            scan={scan}
            canScan={canScan}
            scanPath={scanPath}
            deleteMode={deleteMode}
            confirming={confirming}
            onConfirmingChange={setConfirming}
            onIgnore={(path) => setIgnoredPaths(prev => [...new Set([...prev, path])])}
            onStartCleaning={startCleaning}
            onScanAgain={scanAgain}
            onChangeScope={() => navigate('scan')}
          />
        );
      case 'large':
        return <LargeFilesView scanPath={scanPath} ignoredPaths={ignoredPaths} onStartCleaning={startCleaning} />;
      case 'chats':
        return <ChatFilesView onStartCleaning={startCleaning} />;
      case 'uninstall':
        return <UninstallView onStartCleaning={startCleaning} />;
      case 'map':
        return (
          <DiskMapView
            scanPath={scanPath}
            found={scan.items}
            onStartCleaning={startCleaning}
            onReview={() => navigate('review')}
          />
        );
      case 'history':
        return <HistoryView />;
    }
  };

  return (
    <ShellContext.Provider value={shell}>
      <div className="flex h-screen overflow-hidden">
        <Sidebar
          activeView={activeView}
          onNavigate={navigate}
          locked={cleaning}
          sysInfo={sysInfo}
          foundCount={doneKey && !scanning ? scan.items.length : null}
        />
        <main className="pane flex-1 min-w-0 flex flex-col overflow-hidden ms-2" style={{ background: 'var(--pane)' }}>
          {renderView()}
        </main>
      </div>

      {sheet === 'settings' && (
        <Sheet title={t('settings.title')} onClose={() => setSheet(null)} width={640}>
          <SettingsView
            accent={accent}
            onAccentChange={setAccent}
            theme={theme}
            onThemeChange={setTheme}
            menuBar={menuBar}
            onMenuBarChange={setMenuBar}
            deleteMode={deleteMode}
            onDeleteModeChange={setDeleteMode}
            maxDepth={maxDepth}
            onMaxDepthChange={setMaxDepth}
            ignoredPaths={ignoredPaths}
            onUnhide={(path) => { setIgnoredPaths(prev => prev.filter(p => p !== path)); scan.invalidate(); }}
            onUnhideAll={() => { setIgnoredPaths([]); scan.invalidate(); }}
            autoUpdateCheck={autoUpdateCheck}
            onAutoUpdateCheckChange={setAutoUpdateCheck}
            update={update}
            onCheckForUpdates={() => runUpdateCheck(false)}
            onShowAbout={() => setSheet('about')}
          />
        </Sheet>
      )}
      {sheet === 'about' && (
        <Sheet title={t('nav.about')} onClose={() => setSheet(null)} width={640}>
          <AboutView version={version} update={update} onCheckForUpdates={() => runUpdateCheck(false)} />
        </Sheet>
      )}
    </ShellContext.Provider>
  );
}
