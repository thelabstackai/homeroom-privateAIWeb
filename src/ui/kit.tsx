// Shared UI building blocks. Screens use these instead of ad-hoc markup.

import { createContext, useCallback, useContext, useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Icon, type IconName } from './icons';
import type { MemoryVerdict } from '../core/models/memoryFit';
import { verdictLabel } from '../core/models/memoryFit';

export function cx(...c: Array<string | false | null | undefined>): string {
  return c.filter(Boolean).join(' ');
}

// ---------- buttons ----------

type ButtonVariant = 'default' | 'primary' | 'danger' | 'danger-solid' | 'ghost';

export function Button({ children, variant = 'default', small, block, busy, icon, className, ...rest }:
  { variant?: ButtonVariant; small?: boolean; block?: boolean; busy?: boolean; icon?: IconName } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" {...rest} disabled={rest.disabled || busy}
      className={cx('btn', variant === 'primary' && 'btn-primary', variant === 'danger' && 'btn-danger', variant === 'danger-solid' && 'btn-danger btn-solid',
        variant === 'ghost' && 'btn-ghost', small && 'btn-sm', block && 'btn-block', className)}>
      {busy ? <span className="spinner" aria-hidden="true" /> : icon ? <Icon name={icon} size={18} /> : null}
      {children}
    </button>
  );
}

export function IconButton({ icon, label, size = 20, ...rest }: { icon: IconName; label: string; size?: number } & React.ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button type="button" className="icon-btn" aria-label={label} title={label} {...rest}>
      <Icon name={icon} size={size} />
    </button>
  );
}

// ---------- page chrome ----------

export function PageHeader({ title, back, actions }: { title: ReactNode; back?: () => void; actions?: ReactNode }) {
  return (
    <header className="page-header">
      {back && <IconButton icon="back" label="Back" onClick={back} />}
      <div className="title">{title}</div>
      {actions}
    </header>
  );
}

export function Section({ title, footer, children }: { title?: ReactNode; footer?: ReactNode; children: ReactNode }) {
  return (
    <section className="section">
      {title && <div className="section-title">{title}</div>}
      {children}
      {footer && <div className="section-footer">{footer}</div>}
    </section>
  );
}

export function List({ children }: { children: ReactNode }) {
  return <div className="list">{children}</div>;
}

/** A list row; becomes a button when `onClick` is set or a link when `href` is set. */
export function Row({ title, subtitle, leading, trailing, onClick, href, chevron, danger }:
  { title: ReactNode; subtitle?: ReactNode; leading?: ReactNode; trailing?: ReactNode; onClick?: () => void; href?: string; chevron?: boolean; danger?: boolean }) {
  const content = (
    <>
      {leading}
      <div className="main">
        <div className="title" style={danger ? { color: 'var(--danger)' } : undefined}>{title}</div>
        {subtitle && <div className="sub">{subtitle}</div>}
      </div>
      {trailing}
      {chevron && <Icon name="chevronRight" size={18} className="chev" />}
    </>
  );
  if (href) return <a className="list-row" href={href}>{content}</a>;
  if (onClick) return <button type="button" className="list-row" onClick={onClick}>{content}</button>;
  return <div className="list-row">{content}</div>;
}

export function EmptyState({ icon, title, children, action }: { icon: IconName; title: string; children?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <div className="icon"><Icon name={icon} size={26} /></div>
      <h3 style={{ color: 'var(--ink)' }}>{title}</h3>
      {children && <div className="small" style={{ maxWidth: 380 }}>{children}</div>}
      {action}
    </div>
  );
}

export function Banner({ kind = 'info', children, onDismiss, action }: { kind?: 'info' | 'warn' | 'danger' | 'ok'; children: ReactNode; onDismiss?: () => void; action?: ReactNode }) {
  const icon: IconName = kind === 'ok' ? 'check' : kind === 'info' ? 'info' : 'alert';
  return (
    <div className={cx('banner', kind === 'warn' && 'banner-warn', kind === 'danger' && 'banner-danger', kind === 'ok' && 'banner-ok')} role={kind === 'danger' ? 'alert' : 'status'}>
      <Icon name={icon} size={18} />
      <div className="grow">{children}</div>
      {action}
      {onDismiss && <IconButton icon="close" label="Dismiss" size={16} onClick={onDismiss} />}
    </div>
  );
}

export function ProgressBar({ value, label }: { value: number | null; label?: string }) {
  return (
    <div className={cx('progress', value === null && 'indeterminate')} role="progressbar" aria-label={label}
      aria-valuemin={0} aria-valuemax={100} aria-valuenow={value === null ? undefined : Math.round(value * 100)}>
      <div style={{ width: `${Math.round((value ?? 0) * 100)}%` }} />
    </div>
  );
}

export function Spinner({ label = 'Loading' }: { label?: string }) {
  return <span className="spinner" role="status" aria-label={label} />;
}

export function VerdictBadge({ verdict }: { verdict: MemoryVerdict }) {
  const cls = verdict === 'fits' ? 'badge-ok' : verdict === 'tight' ? 'badge-warn' : 'badge-danger';
  return <span className={cx('badge', cls)}>{verdictLabel[verdict]}</span>;
}

// ---------- form controls ----------

export function Field({ label, hint, error, children }: { label: string; hint?: ReactNode; error?: string | null; children: (id: string) => ReactNode }) {
  const id = useId();
  return (
    <div className="field">
      <label htmlFor={id}>{label}</label>
      {children(id)}
      {error ? <div className="field-error" role="alert">{error}</div> : hint ? <div className="field-hint">{hint}</div> : null}
    </div>
  );
}

export function Toggle({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <span className="toggle">
      <input type="checkbox" role="switch" aria-label={label} checked={checked} disabled={disabled} onChange={(e) => onChange(e.target.checked)} />
      <span />
    </span>
  );
}

export function Segmented<T extends string>({ value, options, onChange, label }: { value: T; options: { value: T; label: string }[]; onChange: (v: T) => void; label: string }) {
  return (
    <div className="segmented" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

// ---------- dialogs ----------

/** Modal sheet (bottom sheet on phones). Escape and backdrop click close it unless `persistent`. */
export function Sheet({ title, onClose, children, footer, persistent, className }:
  { title: ReactNode; onClose: () => void; children: ReactNode; footer?: ReactNode; persistent?: boolean; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const titleId = useId();
  // Latest callbacks in refs: the effect runs once, so focus isn't reset on every render.
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  const persistentRef = useRef(persistent);
  persistentRef.current = persistent;
  useEffect(() => {
    const previous = document.activeElement as HTMLElement | null;
    const first = ref.current?.querySelector<HTMLElement>('input:not([type=hidden]):not([type=checkbox]):not([hidden]), textarea, select')
      ?? ref.current?.querySelector<HTMLElement>('button:not([data-close]):not([hidden])');
    (first ?? ref.current)?.focus();
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape' && !persistentRef.current) closeRef.current(); };
    document.addEventListener('keydown', onKey);
    return () => { document.removeEventListener('keydown', onKey); previous?.focus?.(); };
  }, []);
  return (
    <div className="backdrop" onMouseDown={(e) => { if (e.target === e.currentTarget && !persistent) onClose(); }}>
      <div ref={ref} className={cx('sheet', className)} role="dialog" aria-modal="true" aria-labelledby={titleId} tabIndex={-1}>
        <div className="sheet-header">
          <h2 id={titleId}>{title}</h2>
          {!persistent && <IconButton icon="close" label="Close" onClick={onClose} data-close="" />}
        </div>
        <div className="sheet-body">{children}</div>
        {footer && <div className="sheet-footer">{footer}</div>}
      </div>
    </div>
  );
}

interface ConfirmOptions {
  title: string;
  message?: ReactNode;
  confirmLabel: string;
  destructive?: boolean;
  cancelLabel?: string;
}

interface FeedbackApi {
  confirm(o: ConfirmOptions): Promise<boolean>;
  alert(title: string, message?: ReactNode): Promise<void>;
  toast(text: string): void;
}

const FeedbackContext = createContext<FeedbackApi | null>(null);

/** `const { confirm, alert, toast } = useFeedback()` — every destructive action must `await confirm(...)`. */
export function useFeedback(): FeedbackApi {
  const f = useContext(FeedbackContext);
  if (!f) throw new Error('useFeedback() outside <FeedbackProvider>');
  return f;
}

export function FeedbackProvider({ children }: { children: ReactNode }) {
  const [dialog, setDialog] = useState<(ConfirmOptions & { resolve: (v: boolean) => void; alertOnly?: boolean }) | null>(null);
  const [toastText, setToastText] = useState<string | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const confirm = useCallback((o: ConfirmOptions) => new Promise<boolean>((resolve) => setDialog({ ...o, resolve })), []);
  const alert = useCallback((title: string, message?: ReactNode) => new Promise<void>((resolve) =>
    setDialog({ title, message, confirmLabel: 'OK', alertOnly: true, resolve: () => resolve() })), []);
  const toast = useCallback((text: string) => {
    setToastText(text);
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setToastText(null), 2200);
  }, []);

  const close = (v: boolean) => { dialog?.resolve(v); setDialog(null); };

  return (
    <FeedbackContext.Provider value={{ confirm, alert, toast }}>
      {children}
      {dialog && (
        <Sheet title={dialog.title} onClose={() => close(false)} className="alert"
          footer={<>
            {!dialog.alertOnly && <Button onClick={() => close(false)}>{dialog.cancelLabel ?? 'Cancel'}</Button>}
            <Button variant={dialog.destructive ? 'danger-solid' : 'primary'} onClick={() => close(true)}>{dialog.confirmLabel}</Button>
          </>}>
          {dialog.message && <div className="muted">{dialog.message}</div>}
        </Sheet>
      )}
      {toastText && <div className="toast" role="status">{toastText}</div>}
    </FeedbackContext.Provider>
  );
}

// ---------- helpers ----------

export async function copyText(text: string): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

export function formatDuration(ms: number): string {
  const s = Math.ceil(ms / 1000);
  if (s < 60) return `${s} s`;
  const m = Math.floor(s / 60);
  return s % 60 ? `${m} min ${s % 60} s` : `${m} min`;
}

export function formatDate(t: number): string {
  const d = new Date(t);
  const today = new Date();
  if (d.toDateString() === today.toDateString()) return d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
}
