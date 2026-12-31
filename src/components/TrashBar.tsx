import { useState } from 'react';
import { Trash2 } from 'lucide-react';

interface TrashBarProps {
  title: string;
  note: string;
  /** "Type DELETE to confirm". */
  prompt: string;
  action: string;
  busy?: boolean;
  onConfirm: () => void;
  /** Text and handler of a button that drops the selection. */
  clear?: { label: string; onClear: () => void };
}

/**
 * Selection bar for the user's own files. They only ever go to the Trash, and only after
 * DELETE is typed. Mounted while something is selected, so the text starts empty each time.
 */
export default function TrashBar({ title, note, prompt, action, busy, onConfirm, clear }: TrashBarProps) {
  const [typed, setTyped] = useState('');
  const ready = typed === 'DELETE' && !busy;
  return (
    <form
      onSubmit={(e) => { e.preventDefault(); if (ready) onConfirm(); }}
      className="glass rounded-[29px] ps-[22px] pe-2.5 py-2.5 flex items-center gap-2.5"
    >
      <div className="flex-1 min-w-0" aria-live="polite">
        <div className="flex items-baseline gap-3">
          <span className="text-[15px] font-semibold truncate">{title}</span>
          {clear && <button type="button" onClick={clear.onClear} className="link whitespace-nowrap">{clear.label}</button>}
        </div>
        <div className="text-xs text-muted truncate" title={note}>{note}</div>
      </div>
      <label className="flex items-center gap-2 text-xs font-medium text-error whitespace-nowrap">
        {prompt}
        <input
          value={typed}
          onChange={(e) => setTyped(e.target.value)}
          placeholder="DELETE"
          dir="ltr"
          autoComplete="off"
          spellCheck={false}
          className="field w-28 font-mono text-on-surface"
        />
      </label>
      <button type="submit" disabled={!ready} className="btn btn-primary h-[38px]">
        <Trash2 className="w-4 h-4" />
        {action}
      </button>
    </form>
  );
}
