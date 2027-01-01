import { invoke } from '../../lib/tauri';
import { useI18n } from '../../i18n';

/** Why a list could not be read, with a way forward. */
export default function LoadError({ error, onRetry }: { error: string; onRetry: () => void }) {
  const { t } = useI18n();
  return (
    <div className="card p-4 space-y-3" role="alert">
      <p className="text-sm">{error}</p>
      <div className="flex gap-2">
        {error.includes('Full Disk Access') && (
          <button className="btn btn-primary" onClick={() => invoke('open_privacy_settings').catch(() => undefined)}>{t('apps.fullAccess')}</button>
        )}
        <button className="btn" onClick={onRetry}>{t('apps.tryAgain')}</button>
      </div>
    </div>
  );
}
