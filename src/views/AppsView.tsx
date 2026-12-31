import { useState } from 'react';
import { useI18n } from '../i18n';
import { PageHeader, Segmented } from '../components/ui';
import ChatFiles from './apps/ChatFiles';
import Uninstall from './apps/Uninstall';

type Page = 'whatsapp' | 'telegram' | 'uninstall';

/** Files of chat apps, and removing an app with everything it keeps (PLAN 4.23 and 4.24). */
export default function AppsView({ onStartCleaning }: { onStartCleaning: (items: CleanupItem[]) => void }) {
  const { t } = useI18n();
  const [page, setPage] = useState<Page>('whatsapp');
  return (
    <>
      <PageHeader title={t('apps.title')} subtitle={t('apps.subtitle')}>
        <Segmented<Page>
          label={t('apps.title')} value={page} onChange={setPage}
          options={[
            { id: 'whatsapp', label: 'WhatsApp' },
            { id: 'telegram', label: 'Telegram' },
            { id: 'uninstall', label: t('apps.uninstall') },
          ]}
        />
      </PageHeader>
      {page === 'uninstall'
        ? <Uninstall onStartCleaning={onStartCleaning} />
        : <ChatFiles key={page} app={page} onStartCleaning={onStartCleaning} />}
    </>
  );
}
