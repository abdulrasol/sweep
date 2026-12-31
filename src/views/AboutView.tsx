import { Globe, Mail, Github } from 'lucide-react';
import UpdatePanel from '../components/UpdatePanel';
import type { UpdateState } from '../lib/updates';
import { useI18n } from '../i18n';

const LINKS = [
  { icon: Globe, label: 'about.website', value: 'sweep.subultech.top', href: 'https://sweep.subultech.top' },
  { icon: Github, label: 'GitHub', value: 'github.com/abdulrasol', href: 'https://github.com/abdulrasol' },
  { icon: Mail, label: 'about.email', value: 'abdulrsol97@gmail.com', href: 'mailto:abdulrsol97@gmail.com' },
];

interface AboutViewProps {
  version: string;
  update: UpdateState;
  onCheckForUpdates: () => void;
}

export default function AboutView({ version, update, onCheckForUpdates }: AboutViewProps) {
  const { t, td } = useI18n();
  return (
    <div className="space-y-4">
      <header className="flex items-center gap-4">
        <img src="/sweep.svg" alt="" className="w-16 h-16 rounded-2xl object-cover" />
        <div>
          <h2 className="text-xl font-bold">Sweep</h2>
          <p className="text-sm text-muted">
            {t('about.tagline')}
          </p>
          <p className="text-xs text-muted tabular-nums mt-0.5">{t('about.version', { version: version || '–' })}</p>
        </div>
      </header>

      <section className="card px-5 py-4">
        <UpdatePanel update={update} onCheck={onCheckForUpdates} />
      </section>

      <section className="grid grid-cols-[1fr_230px] gap-4">
        <div className="card p-5 space-y-3 text-sm text-muted leading-relaxed">
          <h3 className="text-sm font-semibold text-on-surface">{t('about.why')}</h3>
          <p>
            {t('about.story1a')}
            <code dir="ltr" className="font-mono text-xs px-1 py-0.5 rounded bg-fill">flutter run ios</code>
            {t('about.story1b')}<strong className="text-on-surface">{t('about.story1c')}</strong>{t('about.story1d')}
          </p>
          <p>
            {t('about.story2')}
          </p>
          <p className="text-muted">
            {t('about.story3')}
          </p>
        </div>

        <div className="card p-5 space-y-3">
          <div>
            <h3 className="text-sm font-semibold">Abdulrasol Al-Hilo</h3>
            <p className="text-xs text-muted">{t('about.role')}</p>
          </div>
          <ul className="space-y-1">
            {LINKS.map(l => (
              <li key={l.label}>
                <a
                  href={l.href}
                  className="flex items-center gap-2.5 -mx-2 px-2 py-1.5 rounded-md text-sm text-muted hover:text-on-surface hover:bg-fill transition-colors"
                >
                  <l.icon className="w-4 h-4 shrink-0" />
                  <span className="truncate" dir="ltr">{l.value}</span>
                  <span className="sr-only">({td(l.label, l.label)})</span>
                </a>
              </li>
            ))}
          </ul>
        </div>
      </section>

      <p className="text-xs text-muted text-center">{t('about.madeIn')}</p>
    </div>
  );
}
