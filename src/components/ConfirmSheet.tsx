import { useState } from 'react';
import { formatBytes } from '../lib/tauri';
import { goesPermanent } from '../lib/deleteMode';
import { useI18n } from '../i18n';
import { Sheet } from './ui';

interface ConfirmSheetProps {
  items: CleanupItem[];
  deleteMode: 'trash' | 'permanent';
  onCancel: () => void;
  onConfirm: () => void;
}

const sum = (list: CleanupItem[]) => list.reduce((acc, i) => acc + i.size_bytes, 0);

/** The last question before anything is removed: what goes to the Trash and what is gone. */
export default function ConfirmSheet({ items, deleteMode, onCancel, onConfirm }: ConfirmSheetProps) {
  const { t, tn } = useI18n();
  const [typed, setTyped] = useState('');

  const forGood = deleteMode === 'permanent' ? items : items.filter(goesPermanent);
  const toTrash = deleteMode === 'permanent' ? [] : items.filter(i => !goesPermanent(i));
  const dangerCount = items.filter(i => i.status === 'DANGER').length;
  const ready = items.length > 0 && (dangerCount === 0 || typed === 'DELETE');

  return (
    <Sheet
      title={tn('confirm.title', items.length, { size: formatBytes(sum(items)) })}
      onClose={onCancel}
      width={420}
      closeButton={false}
    >
      <form
        className="space-y-4"
        onSubmit={(e) => { e.preventDefault(); if (ready) onConfirm(); }}
      >
        <div className="space-y-2 text-[13px] leading-relaxed">
          {forGood.length > 0 && (
            <p>
              {tn(deleteMode === 'permanent' ? 'confirm.permanentMode' : 'confirm.permanent', forGood.length, { size: formatBytes(sum(forGood)) })}
            </p>
          )}
          {toTrash.length > 0 && <p>{tn('confirm.trash', toTrash.length, { size: formatBytes(sum(toTrash)) })}</p>}
        </div>
        {dangerCount > 0 && (
          <label className="block text-[13px] font-medium text-error">
            {tn('confirm.danger', dangerCount)}
            <input
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              placeholder="DELETE"
              dir="ltr"
              autoComplete="off"
              spellCheck={false}
              className="field block mt-2 w-full font-mono text-on-surface"
            />
          </label>
        )}
        <div className="flex gap-2.5 pt-1">
          <button type="button" onClick={onCancel} className="btn flex-1">{t('ui.cancel')}</button>
          <button type="submit" disabled={!ready} className="btn btn-primary flex-1">{t('confirm.remove')}</button>
        </div>
      </form>
    </Sheet>
  );
}
