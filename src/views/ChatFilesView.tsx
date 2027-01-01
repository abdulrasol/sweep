import { useState } from 'react';
import { useI18n } from '../i18n';
import { PageHeader, Segmented } from '../components/ui';
import ChatFiles from './apps/ChatFiles';

type Page = 'whatsapp' | 'telegram';

/** Photos, videos and documents of the chat apps (PLAN 4.23). */
export default function ChatFilesView({ onStartCleaning }: { onStartCleaning: (items: CleanupItem[]) => void }) {
  const { t } = useI18n();
  const [page, setPage] = useState<Page>('whatsapp');
  return (
    <>
      <PageHeader title={t('chat.title')} subtitle={t('apps.subtitle')}>
        <Segmented<Page>
          label={t('chat.title')} value={page} onChange={setPage}
          options={[
            { id: 'whatsapp', label: 'WhatsApp' },
            { id: 'telegram', label: 'Telegram' },
          ]}
        />
      </PageHeader>
      <ChatFiles key={page} app={page} onStartCleaning={onStartCleaning} />
    </>
  );
}
