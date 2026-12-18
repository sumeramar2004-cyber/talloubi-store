import { useCallback, useEffect, useRef, useState, type ReactElement } from 'react';

export interface ConfirmOptions {
  title: string;
  /** ما سيحدث بالتفصيل (يظهر كقائمة) */
  impact?: string[];
  confirmText?: string;
  danger?: boolean;
  /** حقل نصي مطلوب (مثل سبب الإلغاء) */
  input?: { label: string; min?: number; max?: number; placeholder?: string };
  /** كلمة يجب كتابتها للتأكيد في العمليات الخطيرة جداً */
  typeToConfirm?: string;
}

type Pending = ConfirmOptions & { resolve: (v: string | false) => void };

/**
 * نافذة تأكيد للعمليات الحساسة تشرح أثر العملية قبل تنفيذها.
 * const [dialog, ask] = useConfirm();  const r = await ask({...}); if (r === false) return;
 * تعيد نص الحقل (أو '' إن لم يوجد حقل) عند التأكيد، و false عند الإلغاء.
 */
export function useConfirm(): [ReactElement | null, (o: ConfirmOptions) => Promise<string | false>] {
  const [p, setP] = useState<Pending | null>(null);
  const ask = useCallback((o: ConfirmOptions) => new Promise<string | false>((resolve) => setP({ ...o, resolve })), []);
  const close = (v: string | false) => { p?.resolve(v); setP(null); };
  return [p ? <ConfirmDialog key={p.title} p={p} onClose={close} /> : null, ask];
}

function ConfirmDialog({ p, onClose }: { p: Pending; onClose: (v: string | false) => void }) {
  const [text, setText] = useState('');
  const [typed, setTyped] = useState('');
  const first = useRef<HTMLInputElement | HTMLButtonElement | null>(null);
  useEffect(() => {
    first.current?.focus();
    const k = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(false); };
    window.addEventListener('keydown', k);
    return () => window.removeEventListener('keydown', k);
  }, [onClose]);
  const min = p.input?.min ?? 0;
  const okInput = !p.input || text.trim().length >= min;
  const okType = !p.typeToConfirm || typed.trim() === p.typeToConfirm;
  return (
    <div className="modal-back" onClick={(e) => { if (e.target === e.currentTarget) onClose(false); }}>
      <div className="modal" role="alertdialog" aria-modal="true" aria-labelledby="cf-title">
        <h2 id="cf-title">{p.title}</h2>
        {!!p.impact?.length && <ul className="impact">{p.impact.map((t) => <li key={t}>{t}</li>)}</ul>}
        {p.input && (
          <label className="field"><span>{p.input.label}</span>
            <textarea ref={(el) => { first.current = el as unknown as HTMLInputElement; }} rows={2} maxLength={p.input.max ?? 280}
              placeholder={p.input.placeholder} value={text} onChange={(e) => setText(e.target.value)} />
            {min > 0 && <small className="muted">{text.trim().length < min ? `اكتب ${min} أحرف على الأقل` : ' '}</small>}
          </label>
        )}
        {p.typeToConfirm && (
          <label className="field"><span>للتأكيد اكتب: <strong>{p.typeToConfirm}</strong></span>
            <input ref={(el) => { if (!p.input) first.current = el; }} value={typed} onChange={(e) => setTyped(e.target.value)} aria-label="كلمة التأكيد" />
          </label>
        )}
        <div className="row2 gap-top">
          <button type="button" className="btn btn-outline" onClick={() => onClose(false)} ref={(el) => { if (!p.input && !p.typeToConfirm) first.current = el; }}>تراجع</button>
          <button type="button" className={p.danger ? 'btn btn-danger' : 'btn btn-brand'} disabled={!okInput || !okType} onClick={() => onClose(p.input ? text.trim() : '')}>
            {p.confirmText ?? 'تأكيد'}
          </button>
        </div>
      </div>
    </div>
  );
}
