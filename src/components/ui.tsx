import { createContext, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { ArrowUpCircle, Check, ChevronDown, SlidersHorizontal, X } from 'lucide-react';
import { useI18n } from '../i18n';

/** What every screen's header offers besides its own controls. */
export interface Shell {
  openSettings: () => void;
  /** Newer version found by the update check, or null. */
  updateVersion: string | null;
}

export const ShellContext = createContext<Shell>({ openSettings: () => undefined, updateVersion: null });

/** Title bar of a screen. The empty parts drag the window. */
export function PageHeader({ title, subtitle, children }: { title: string; subtitle?: ReactNode; children?: ReactNode }) {
  const { t } = useI18n();
  const { openSettings, updateVersion } = useContext(ShellContext);
  return (
    <header
      data-tauri-drag-region
      className="shrink-0 flex items-center gap-2 px-5 pt-3.5 pb-3 mac:rtl:pe-[92px]"
    >
      <div data-tauri-drag-region className="flex-1 min-w-0">
        <h1 data-tauri-drag-region className="text-[17px] leading-[22px] font-bold truncate">{title}</h1>
        {subtitle && (
          <div data-tauri-drag-region className="text-xs leading-[17px] text-muted truncate">{subtitle}</div>
        )}
      </div>
      {children}
      {updateVersion && (
        <button onClick={openSettings} title={t('header.updateAvailable', { version: updateVersion })} className="btn text-accent">
          <ArrowUpCircle className="w-4 h-4" />
          {t('header.updateTo', { version: updateVersion })}
        </button>
      )}
      <button onClick={openSettings} aria-label={t('nav.settings')} title={t('nav.settings')} className="btn btn-icon">
        <SlidersHorizontal className="w-4 h-4" />
      </button>
    </header>
  );
}

export interface Option<T extends string> {
  id: T;
  label: string;
  /** Muted text at the end of the row, such as a size. */
  note?: string;
}

/** Two to four choices side by side. */
export function Segmented<T extends string>({ label, value, options, onChange, disabled }: {
  label: string; value: T; options: Option<T>[]; onChange: (id: T) => void; disabled?: boolean;
}) {
  return (
    <div role="radiogroup" aria-label={label} className="flex shrink-0 p-[3px] rounded-full bg-fill">
      {options.map(o => (
        <button
          key={o.id}
          role="radio"
          aria-checked={value === o.id}
          disabled={disabled}
          onClick={() => onChange(o.id)}
          className={`h-[28px] px-3.5 rounded-full text-xs font-medium whitespace-nowrap transition-colors disabled:opacity-50
            ${value === o.id ? 'bg-segment shadow-sm' : 'hover:bg-fill'}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

/** A filter that opens a glass menu. `isSet` marks a choice that hides something. */
export function Dropdown<T extends string>({ label, value, options, onChange, isSet, text }: {
  label: string;
  value: T;
  options: Option<T>[];
  onChange: (id: T) => void;
  isSet?: boolean;
  /** Text on the button, when it differs from the chosen option's label. */
  text?: string;
}) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement | null>(null);
  const button = useRef<HTMLButtonElement | null>(null);
  const menuId = useId();

  useEffect(() => {
    if (!open) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setOpen(false);
    };
    const rows = box.current?.querySelectorAll<HTMLElement>('[role="option"]');
    (box.current?.querySelector<HTMLElement>('[aria-selected="true"]') ?? rows?.[0])?.focus();
    document.addEventListener('pointerdown', away);
    return () => document.removeEventListener('pointerdown', away);
  }, [open]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (!open) return;
    if (e.key === 'Escape') {
      e.stopPropagation();
      setOpen(false);
      button.current?.focus();
    }
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const rows = [...(box.current?.querySelectorAll<HTMLElement>('[role="option"]') ?? [])];
      const at = rows.indexOf(document.activeElement as HTMLElement);
      rows[(at + (e.key === 'ArrowDown' ? 1 : -1) + rows.length) % rows.length]?.focus();
    }
  };

  return (
    <div ref={box} onKeyDown={onKeyDown} className={`relative ${open ? 'z-30' : ''}`}>
      <button
        ref={button}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        aria-label={`${label}: ${text ?? options.find(o => o.id === value)?.label ?? ''}`}
        onClick={() => setOpen(v => !v)}
        className={`btn h-[34px] ps-3.5 pe-2.5 gap-1 text-xs ${isSet ? 'text-accent font-bold' : ''}`}
      >
        <span className="max-w-[150px] truncate">{text ?? options.find(o => o.id === value)?.label}</span>
        <ChevronDown className="w-3.5 h-3.5 shrink-0" />
      </button>
      {open && (
        <div
          id={menuId}
          role="listbox"
          aria-label={label}
          className="glass glass-thick absolute end-0 top-[40px] min-w-[190px] max-w-[300px] max-h-[340px] overflow-y-auto rounded-[18px] p-1.5"
        >
          {options.map(o => (
            <button
              key={o.id}
              role="option"
              aria-selected={value === o.id}
              onClick={() => { onChange(o.id); setOpen(false); button.current?.focus(); }}
              className={`menu-row ${value === o.id ? 'font-semibold' : ''}`}
            >
              <span className="flex-1 truncate">{o.label}</span>
              {o.note && <span className="text-xs opacity-80 whitespace-nowrap">{o.note}</span>}
              <Check className={`w-3.5 h-3.5 shrink-0 ${value === o.id ? '' : 'invisible'}`} strokeWidth={2.4} />
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

export function Switch({ on, onChange, label }: { on: boolean; onChange: (on: boolean) => void; label: string }) {
  return (
    <button
      role="switch"
      aria-checked={on}
      aria-label={label}
      onClick={() => onChange(!on)}
      className={`w-[46px] h-[22px] shrink-0 rounded-full p-0.5 transition-colors ${on ? 'bg-primary' : 'bg-muted'}`}
    >
      <SwitchKnob on={on} />
    </button>
  );
}

export function SwitchKnob({ on }: { on: boolean }) {
  return (
    <span className={`block w-[27px] h-[18px] rounded-full bg-white shadow-sm transition-transform ${on ? 'translate-x-[15px] rtl:-translate-x-[15px]' : ''}`} />
  );
}

export function Checkbox({ checked, partial, disabled, onChange, label }: {
  checked: boolean; partial?: boolean; disabled?: boolean; onChange: () => void; label: string;
}) {
  return (
    <button
      role="checkbox"
      aria-checked={partial ? 'mixed' : checked}
      aria-label={label}
      title={disabled ? undefined : label}
      disabled={disabled}
      onClick={(e) => { e.stopPropagation(); onChange(); }}
      className={`w-[18px] h-[18px] shrink-0 rounded-[6px] border grid place-items-center text-white transition-colors
        ${checked || partial ? 'bg-primary border-primary' : 'border-muted bg-control'}
        ${disabled ? 'opacity-35 cursor-not-allowed' : ''}`}
    >
      {checked && <Check className="w-3 h-3" strokeWidth={3.2} />}
      {!checked && partial && <span className="w-2 h-0.5 bg-white rounded" />}
    </button>
  );
}

/** A dialog over the window. Escape and a click outside close it. */
export function Sheet({ title, onClose, children, width = 540, closeButton = true }: {
  title: string; onClose: () => void; children: ReactNode; width?: number; closeButton?: boolean;
}) {
  const { t } = useI18n();
  const titleId = useId();
  const box = useRef<HTMLDivElement | null>(null);
  const close = useRef(onClose);
  close.current = onClose;

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    box.current?.focus();
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') close.current();
      if (e.key !== 'Tab' || !box.current) return;
      const all = [...box.current.querySelectorAll<HTMLElement>('button:not(:disabled), input:not(:disabled), select, a[href]')];
      if (all.length === 0) return;
      const first = all[0];
      const last = all[all.length - 1];
      const at = document.activeElement;
      if (e.shiftKey && (at === first || at === box.current)) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && at === last) { e.preventDefault(); first.focus(); }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('keydown', onKeyDown);
      before?.focus();
    };
  }, []);

  return (
    <div
      className="fixed inset-0 z-50 grid place-items-center p-6"
      style={{ background: 'var(--scrim)' }}
      onPointerDown={(e) => { if (e.target === e.currentTarget) onClose(); }}
    >
      <div
        ref={box}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        tabIndex={-1}
        className="glass glass-thick rounded-[28px] max-w-full max-h-full flex flex-col outline-none overflow-hidden"
        style={{ width }}
      >
        <div className="flex items-center justify-between gap-4 px-6 pt-5 pb-3 shrink-0">
          <h2 id={titleId} className="text-[17px] font-bold">{title}</h2>
          {closeButton && (
            <button onClick={onClose} aria-label={t('ui.close')} title={t('ui.close')} className="btn btn-icon w-8 h-8">
              <X className="w-4 h-4" />
            </button>
          )}
        </div>
        <div className="px-6 pb-6 overflow-y-auto">{children}</div>
      </div>
    </div>
  );
}

/** A small glass ball filled to `level` (0 to 1) with colored liquid. */
export function Orb({ level, color }: { level: number; color: string }) {
  const part = Math.min(1, Math.max(0, level));
  return (
    <span
      aria-hidden
      className="block relative w-[52px] h-[52px] rounded-full shrink-0 overflow-hidden"
      style={{ background: `color-mix(in srgb, ${color} 25%, transparent)` }}
    >
      <Liquid level={part} color={color} wave={7} />
      <span className="absolute inset-0 rounded-full" style={{ boxShadow: 'inset 0 0 0 1.25px rgba(255,255,255,.7), inset 0 8px 14px -6px rgba(255,255,255,.7)' }} />
      <span className="absolute left-[9px] top-[5px] w-6 h-3 rounded-full -rotate-[24deg]" style={{ background: 'radial-gradient(closest-side, rgba(255,255,255,.95), transparent)' }} />
    </span>
  );
}

/** Liquid with a moving surface, filling its parent from the bottom. */
export function Liquid({ level, color, wave }: { level: number; color: string; wave: number }) {
  if (level <= 0) return null;
  return (
    <span
      className="absolute inset-x-0 bottom-0 transition-[height] duration-500"
      style={{ height: `${level * 100}%`, background: color }}
    >
      {level < 0.98 && (
        <svg
          width="200%" height={wave} viewBox="0 0 400 12" preserveAspectRatio="none"
          className="tide absolute left-0" style={{ top: 1 - wave }}
        >
          <path d="M0 6C25 0 75 0 100 6S175 12 200 6S275 0 300 6S375 12 400 6V12H0z" fill={color} />
        </svg>
      )}
    </span>
  );
}
