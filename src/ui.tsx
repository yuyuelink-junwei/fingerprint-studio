import type { ReactNode } from 'react';

export function Field(props: { label?: string; hint?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <div className={'field ' + (props.className ?? '')}>
      {props.label ? <label className="field-label">{props.label}</label> : null}
      {props.children}
      {props.hint ? <div className="field-hint">{props.hint}</div> : null}
    </div>
  );
}

export function Switch(props: { checked: boolean; onChange: (v: boolean) => void; label?: ReactNode; disabled?: boolean }) {
  return (
    <label className="switch">
      <input
        type="checkbox"
        checked={props.checked}
        disabled={props.disabled}
        onChange={(e) => props.onChange(e.target.checked)}
      />
      {props.label ? <span style={{ fontSize: 12, color: 'var(--muted)' }}>{props.label}</span> : null}
    </label>
  );
}

export function Badge(props: { kind?: 'ok' | 'err' | 'warn' | 'info' | 'muted'; children: ReactNode }) {
  return <span className={'badge ' + (props.kind ?? 'muted')}>{props.children}</span>;
}

export function Modal(props: { title: string; onClose: () => void; children: ReactNode; footer?: ReactNode; width?: number }) {
  return (
    <div className="modal-mask" onMouseDown={(e) => e.target === e.currentTarget && props.onClose()}>
      <div className="modal" style={props.width ? { width: props.width } : undefined}>
        <h3>{props.title}</h3>
        {props.children}
        {props.footer ? <div className="modal-foot">{props.footer}</div> : null}
      </div>
    </div>
  );
}

export interface ToastItem {
  id: number;
  kind: 'ok' | 'err' | 'info';
  text: string;
}

export function Toasts(props: { items: ToastItem[]; dismiss: (id: number) => void }) {
  return (
    <div className="toasts">
      {props.items.map((t) => (
        <div key={t.id} className={'toast ' + (t.kind === 'ok' ? 'ok' : t.kind === 'err' ? 'err' : '')} onClick={() => props.dismiss(t.id)}>
          {t.text}
        </div>
      ))}
    </div>
  );
}

export function ProgressBar(props: { percent: number }) {
  return (
    <div className="progress">
      <i style={{ width: `${Math.max(0, Math.min(100, props.percent))}%` }} />
    </div>
  );
}

export function Empty(props: { icon: string; title: string; hint?: ReactNode; action?: ReactNode }) {
  return (
    <div className="empty">
      <span className="big">{props.icon}</span>
      <div style={{ color: 'var(--text)', marginBottom: 6 }}>{props.title}</div>
      {props.hint ? <div style={{ fontSize: 12, marginBottom: 12 }}>{props.hint}</div> : null}
      {props.action}
    </div>
  );
}
