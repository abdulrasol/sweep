import type { ReactNode } from 'react';
import { ACCENTS } from '../lib/accents';
import UpdatePanel from '../components/UpdatePanel';
import type { UpdateState } from '../lib/updates';
import { SEARCH_DEPTHS } from '../lib/scanDepth';
import { isMac } from '../lib/appearance';
import { tildePath } from '../lib/paths';
import { useI18n, LANGUAGES } from '../i18n';
import { Segmented, Switch } from '../components/ui';

interface SettingsViewProps {
  accent: string;
  onAccentChange: (accent: string) => void;
  theme: 'light' | 'dark';
  onThemeChange: (theme: 'light' | 'dark') => void;
  menuBar: boolean;
  onMenuBarChange: (on: boolean) => void;
  deleteMode: 'trash' | 'permanent';
  onDeleteModeChange: (mode: 'trash' | 'permanent') => void;
  maxDepth: number;
  onMaxDepthChange: (depth: number) => void;
  ignoredPaths: string[];
  onUnhide: (path: string) => void;
  onUnhideAll: () => void;
  autoUpdateCheck: boolean;
  onAutoUpdateCheckChange: (on: boolean) => void;
  update: UpdateState;
  onCheckForUpdates: () => void;
  onShowAbout: () => void;
}

function Row({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <div className="flex items-center justify-between gap-5 px-4 py-3">
      <div className="min-w-0">
        <p className="text-[13px] font-semibold">{title}</p>
        {hint && <p className="text-xs text-muted leading-snug">{hint}</p>}
      </div>
      {children}
    </div>
  );
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="px-1 text-xs font-semibold text-muted">{title}</h3>
      <div className="card divide-y divide-outline">{children}</div>
    </section>
  );
}

export default function SettingsView({
  accent, onAccentChange, theme, onThemeChange,
  menuBar, onMenuBarChange, deleteMode, onDeleteModeChange, maxDepth, onMaxDepthChange,
  ignoredPaths, onUnhide, onUnhideAll,
  autoUpdateCheck, onAutoUpdateCheckChange, update, onCheckForUpdates, onShowAbout,
}: SettingsViewProps) {
  const { t, td, lang, setLang } = useI18n();
  return (
    <div className="space-y-4">
      <Section title={t('settings.appearance')}>
        <Row title={t('settings.language')}>
          <Segmented label={t('settings.language')} value={lang} onChange={setLang} options={LANGUAGES} />
        </Row>
        <Row title={t('settings.theme')}>
          <Segmented
            label={t('settings.theme')} value={theme} onChange={onThemeChange}
            options={[{ id: 'light', label: t('settings.light') }, { id: 'dark', label: t('settings.dark') }]}
          />
        </Row>
        <Row title={t('settings.accent')}>
          <div className="flex gap-2.5" role="radiogroup" aria-label={t('settings.accent')}>
            {ACCENTS.map(c => (
              <button
                key={c.id}
                role="radio"
                aria-checked={accent === c.id}
                aria-label={td(`accent.${c.id}`, c.label)}
                title={td(`accent.${c.id}`, c.label)}
                onClick={() => onAccentChange(c.id)}
                className={`w-6 h-6 rounded-full border-[3px] ${accent === c.id ? 'border-on-surface' : 'border-transparent'}`}
                style={{ background: c.fill, backgroundClip: 'padding-box' }}
              />
            ))}
          </div>
        </Row>
        {isMac && (
          <Row title={t('settings.menuBar')} hint={t('settings.menuBarHint')}>
            <Switch label={t('settings.menuBar')} on={menuBar} onChange={onMenuBarChange} />
          </Row>
        )}
      </Section>

      <Section title={t('settings.scanning')}>
        <Row title={t('settings.depth')} hint={t('settings.depthHint')}>
          <Segmented
            label={t('settings.depth')} value={String(maxDepth)} onChange={(d) => onMaxDepthChange(Number(d))}
            options={SEARCH_DEPTHS.map(d => ({ id: String(d), label: String(d) }))}
          />
        </Row>
      </Section>

      <Section title={t('settings.removal')}>
        <Row title={t('settings.whenRemoving')} hint={t('settings.whenRemovingHint')}>
          <Segmented
            label={t('settings.whenRemoving')} value={deleteMode} onChange={onDeleteModeChange}
            options={[{ id: 'trash', label: t('settings.toTrash') }, { id: 'permanent', label: t('settings.permanent') }]}
          />
        </Row>
      </Section>

      <Section title={t('settings.updates')}>
        <Row title={t('settings.checkAtLaunch')} hint={t('settings.checkAtLaunchHint')}>
          <Switch label={t('settings.checkAtLaunchLabel')} on={autoUpdateCheck} onChange={onAutoUpdateCheckChange} />
        </Row>
        <div className="px-4 py-3">
          <UpdatePanel update={update} onCheck={onCheckForUpdates} />
        </div>
      </Section>

      <Section title={t('settings.hidden')}>
        {ignoredPaths.length === 0 ? (
          <p className="px-4 py-3 text-[13px] text-muted">{t('settings.nothingHidden')}</p>
        ) : (
          <>
            <div className="flex items-center justify-between gap-4 px-4 py-3">
              <p className="text-xs text-muted">{t('settings.hiddenHint')}</p>
              {ignoredPaths.length > 1 && <button onClick={onUnhideAll} className="link shrink-0">{t('settings.showAll')}</button>}
            </div>
            {ignoredPaths.map(p => (
              <div key={p} className="flex items-center gap-3 px-4 py-2.5">
                <span className="flex-1 min-w-0 font-mono text-xs truncate text-start" dir="ltr" title={p}>{tildePath(p)}</span>
                <button onClick={() => onUnhide(p)} className="link shrink-0">{t('settings.showAgain')}</button>
              </div>
            ))}
          </>
        )}
      </Section>

      <button onClick={onShowAbout} className="link">{t('menu.about')}</button>
    </div>
  );
}
