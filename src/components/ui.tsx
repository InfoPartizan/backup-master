import { t } from '../lib/i18n';
import { useEffect, useRef, useState, type ButtonHTMLAttributes, type ReactNode } from 'react';
import { IChevron, IX } from './icons';
import type { RunStatus } from '../lib/types';

const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(' ');
export { cx };

type BtnVariant = 'primary' | 'secondary' | 'ghost' | 'danger' | 'quiet';
type BtnSize = 'sm' | 'md' | 'lg';

const VARIANT: Record<BtnVariant, string> = {
  primary: 'bg-accent text-accent-ink hover:bg-accent-hover active:translate-y-px shadow-[inset_0_-1px_0_rgb(0_0_0/0.18)]',
  secondary: 'bg-surface text-ink border border-line hover:border-line-2 hover:bg-surface-2 active:translate-y-px',
  ghost: 'text-ink-2 hover:text-ink hover:bg-sunken/60',
  quiet: 'text-ink-3 hover:text-ink',
  danger: 'bg-surface text-err border border-line hover:border-err/50 hover:bg-err/5',
};
const SIZE: Record<BtnSize, string> = {
  sm: 'h-7 px-2.5 text-[12px] gap-1.5 rounded-md',
  md: 'h-8 px-3 gap-2 rounded-lg',
  lg: 'h-10 px-4 gap-2 rounded-[10px] text-[13.5px] font-medium',
};

export function Button({
  variant = 'secondary',
  size = 'md',
  icon,
  className,
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: BtnVariant; size?: BtnSize; icon?: ReactNode }) {
  return (
    <button
      type="button"
      className={cx(
        'inline-flex shrink-0 items-center justify-center whitespace-nowrap font-[450] transition-[background,border-color,color] duration-100 disabled:pointer-events-none disabled:opacity-40',
        VARIANT[variant],
        SIZE[size],
        className,
      )}
      {...rest}
    >
      {icon}
      {children}
    </button>
  );
}

export function IconButton({
  label,
  className,
  children,
  active,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { label: string; active?: boolean }) {
  return (
    <button
      type="button"
      title={label}
      aria-label={label}
      className={cx(
        'inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-ink-2 transition-colors hover:bg-sunken/70 hover:text-ink disabled:opacity-40',
        active && 'bg-sunken text-ink',
        className,
      )}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Toggle({ checked, onChange, disabled, label }: { checked: boolean; onChange: (v: boolean) => void; disabled?: boolean; label?: string }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cx(
        'relative h-[20px] w-[34px] shrink-0 rounded-full border transition-colors duration-150 disabled:opacity-40',
        checked ? 'border-accent bg-accent' : 'border-line-2 bg-sunken',
      )}
    >
      <span
        className={cx(
          'absolute top-[2px] h-[14px] w-[14px] rounded-full shadow-[0_1px_2px_rgb(0_0_0/0.25)] transition-[left,background] duration-150',
          checked ? 'left-[16px] bg-accent-ink' : 'left-[2px] bg-surface',
        )}
      />
    </button>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange,
  size = 'md',
  className,
}: {
  value: T;
  options: { value: T; label: ReactNode; title?: string }[];
  onChange: (v: T) => void;
  size?: 'sm' | 'md';
  className?: string;
}) {
  return (
    <div className={cx('inline-flex rounded-lg border border-line bg-sunken/60 p-[2px]', className)}>
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          title={o.title}
          onClick={() => onChange(o.value)}
          className={cx(
            'flex flex-1 items-center justify-center gap-1.5 whitespace-nowrap rounded-[6px] px-3 transition-colors',
            size === 'sm' ? 'h-6 text-[12px]' : 'h-[28px]',
            value === o.value ? 'bg-surface text-ink shadow-[0_1px_2px_rgb(0_0_0/0.08),0_0_0_1px_var(--line)]' : 'text-ink-2 hover:text-ink',
          )}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Field({
  label,
  hint,
  error,
  children,
  className,
  aside,
}: {
  label?: ReactNode;
  hint?: ReactNode;
  error?: ReactNode;
  children: ReactNode;
  className?: string;
  aside?: ReactNode;
}) {
  return (
    <label className={cx('block', className)}>
      {(label || aside) && (
        <span className="mb-1.5 flex items-baseline justify-between gap-3">
          <span className="text-[12.5px] font-medium text-ink-2">{label}</span>
          {aside}
        </span>
      )}
      {children}
      {error ? <span className="mt-1.5 block text-[12px] text-err">{error}</span> : hint ? <span className="mt-1.5 block text-[12px] leading-snug text-ink-3">{hint}</span> : null}
    </label>
  );
}

/** A settings row: title + description on the left, control on the right. */
export function Row({ title, desc, children, disabled }: { title: ReactNode; desc?: ReactNode; children: ReactNode; disabled?: boolean }) {
  return (
    <div className={cx('flex items-start justify-between gap-6 py-3', disabled && 'opacity-50')}>
      <div className="min-w-0">
        <div className="text-[13px] text-ink">{title}</div>
        {desc && <div className="mt-0.5 max-w-[52ch] text-[12px] leading-snug text-ink-3">{desc}</div>}
      </div>
      <div className="flex shrink-0 items-center gap-2 pt-0.5">{children}</div>
    </div>
  );
}

export function Select<T extends string>({
  value,
  onChange,
  options,
  className,
}: {
  value: T;
  onChange: (v: T) => void;
  options: { value: T; label: string }[];
  className?: string;
}) {
  return (
    <div className={cx('relative', className)}>
      <select
        value={value}
        onChange={(e) => onChange(e.target.value as T)}
        className="field appearance-none pr-8"
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
      <IChevron size={12} className="pointer-events-none absolute right-3 top-1/2 -translate-y-1/2 rotate-90 text-ink-3" />
    </div>
  );
}

export function Disclosure({ title, children, defaultOpen = false, meta }: { title: ReactNode; children: ReactNode; defaultOpen?: boolean; meta?: ReactNode }) {
  const [open, setOpen] = useState(defaultOpen);
  return (
    <div>
      <button type="button" onClick={() => setOpen(!open)} className="group flex w-full items-center gap-2 py-2 text-left text-[12.5px] text-ink-2 hover:text-ink">
        <IChevron size={12} className={cx('transition-transform', open && 'rotate-90')} />
        <span className="font-medium">{title}</span>
        {meta && <span className="ml-auto text-ink-3">{meta}</span>}
      </button>
      {open && <div className="fade-in pb-2 pl-5">{children}</div>}
    </div>
  );
}

export function Sheet({
  open,
  onClose,
  children,
  width = 640,
  title,
  footer,
  bare,
}: {
  open: boolean;
  onClose: () => void;
  children: ReactNode;
  width?: number;
  title?: ReactNode;
  footer?: ReactNode;
  bare?: boolean;
}) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="fade-in fixed inset-0 z-50 flex items-center justify-center bg-[var(--overlay)] p-6 backdrop-blur-[2px]" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div
        className="sheet-in flex max-h-full w-full flex-col overflow-hidden rounded-2xl border border-line bg-bg shadow-pop"
        style={{ maxWidth: width }}
        role="dialog"
        aria-modal
      >
        {!bare && (
          <div className="flex h-14 shrink-0 items-center justify-between border-b border-line px-6">
            <div className="text-[15px] font-semibold tracking-[-0.01em]">{title}</div>
            <IconButton label={t("Закрыть")} onClick={onClose}>
              <IX />
            </IconButton>
          </div>
        )}
        <div className="min-h-0 flex-1 overflow-y-auto">{children}</div>
        {footer && <div className="flex shrink-0 items-center gap-2 border-t border-line bg-chrome/50 px-6 py-3">{footer}</div>}
      </div>
    </div>
  );
}

export function Collapse({ open, children, className }: { open: boolean; children: ReactNode; className?: string }) {
  return (
    <div className={cx('fold morph', className)} data-closed={open ? undefined : ''} aria-hidden={!open}>
      <div>{children}</div>
    </div>
  );
}

export function Menu({ trigger, items, align = 'right' }: { trigger: (open: () => void) => ReactNode; items: ({ label: string; icon?: ReactNode; onClick: () => void; danger?: boolean; disabled?: boolean } | 'sep')[]; align?: 'left' | 'right' }) {
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!ref.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    window.addEventListener('mousedown', onDown);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('mousedown', onDown);
      window.removeEventListener('keydown', onKey);
    };
  }, [open]);
  return (
    <div ref={ref} className="relative">
      {trigger(() => setOpen((v) => !v))}
      {open && (
        <div className={cx('sheet-in absolute top-full z-40 mt-1 min-w-[210px] rounded-xl border border-line bg-surface p-1 shadow-pop', align === 'right' ? 'right-0' : 'left-0')}>
          {items.map((it, i) =>
            it === 'sep' ? (
              <div key={i} className="my-1 h-px bg-line" />
            ) : (
              <button
                key={i}
                type="button"
                disabled={it.disabled}
                onClick={() => {
                  setOpen(false);
                  it.onClick();
                }}
                className={cx(
                  'flex h-8 w-full items-center gap-2.5 whitespace-nowrap rounded-lg px-2.5 text-left disabled:opacity-40',
                  it.danger ? 'text-err hover:bg-err/8' : 'text-ink hover:bg-surface-2',
                )}
              >
                <span className="text-ink-3">{it.icon}</span>
                {it.label}
              </button>
            ),
          )}
        </div>
      )}
    </div>
  );
}

const STATUS_COLOR: Record<RunStatus | 'idle' | 'running', string> = {
  ok: 'bg-ok',
  warn: 'bg-warn',
  error: 'bg-err',
  stopped: 'bg-ink-3',
  idle: 'bg-line-2',
  running: 'bg-accent breathe',
};

export function Dot({ status, className }: { status: RunStatus | 'idle' | 'running'; className?: string }) {
  return <span className={cx('inline-block h-[7px] w-[7px] shrink-0 rounded-full', STATUS_COLOR[status], className)} />;
}

export function Kbd({ children }: { children: ReactNode }) {
  return <kbd className="mono rounded border border-line bg-surface px-1 py-px text-[10.5px] text-ink-3">{children}</kbd>;
}

export function Spinner({ size = 14 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 16 16" className="animate-spin" aria-hidden>
      <circle cx="8" cy="8" r="6" fill="none" stroke="currentColor" strokeOpacity=".2" strokeWidth="1.8" />
      <path d="M14 8a6 6 0 0 0-6-6" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
    </svg>
  );
}

export function Callout({ tone = 'info', children, icon }: { tone?: 'info' | 'warn' | 'err' | 'ok'; children: ReactNode; icon?: ReactNode }) {
  const tones = {
    info: 'border-line bg-surface-2 text-ink-2',
    warn: 'border-warn/30 bg-warn/8 text-ink',
    err: 'border-err/30 bg-err/7 text-ink',
    ok: 'border-ok/30 bg-ok/8 text-ink',
  };
  return (
    <div className={cx('flex gap-2.5 rounded-xl border px-3.5 py-2.5 text-[12.5px] leading-snug', tones[tone])}>
      {icon && <span className="mt-px shrink-0">{icon}</span>}
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  );
}

export function Chips({ values, onChange, placeholder, suggestions = [] }: { values: string[]; onChange: (v: string[]) => void; placeholder?: string; suggestions?: { label: string; value: string }[] }) {
  const [text, setText] = useState('');
  const add = (v: string) => {
    const t = v.trim();
    if (t && !values.includes(t)) onChange([...values, t]);
    setText('');
  };
  const free = suggestions.filter((s) => !values.includes(s.value));
  return (
    <div>
      <div className="field flex h-auto min-h-[34px] flex-wrap items-center gap-1.5 py-1.5">
        {values.map((v) => (
          <span key={v} className="mono inline-flex h-6 items-center gap-1 rounded-md border border-line bg-surface-2 pl-2 pr-1 text-[11.5px]">
            {v}
            <button type="button" className="rounded p-0.5 text-ink-3 hover:text-err" onClick={() => onChange(values.filter((x) => x !== v))} aria-label={`Remove ${v}`}>
              <IX size={11} />
            </button>
          </span>
        ))}
        <input
          value={text}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' || e.key === ',') {
              e.preventDefault();
              add(text);
            } else if (e.key === 'Backspace' && !text && values.length) onChange(values.slice(0, -1));
          }}
          onBlur={() => text && add(text)}
          placeholder={values.length ? '' : placeholder}
          className="mono min-w-[120px] flex-1 bg-transparent text-[12px] outline-none placeholder:text-ink-3"
        />
      </div>
      {free.length > 0 && (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {free.map((s) => (
            <button key={s.value} type="button" onClick={() => add(s.value)} className="h-6 rounded-md border border-dashed border-line-2 px-2 text-[11.5px] text-ink-2 hover:border-accent hover:text-accent">
              + {s.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
