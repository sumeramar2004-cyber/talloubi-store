import { useRef, useState } from 'react';
import { Icon } from './Icon';
import { compressImage, ImageError } from '../lib/image';
import type { BankDetails } from '../lib/types';
import { useStore } from '../lib/store';

function CopyRow({ label, value }: { label: string; value: string }) {
  const { showToast } = useStore();
  if (!value) return null;
  return (
    <div className="bank-row">
      <span><small>{label}</small><strong dir="auto">{value}</strong></span>
      <button type="button" className="icon-btn" aria-label={`نسخ ${label}`} onClick={async () => {
        try { await navigator.clipboard.writeText(value); showToast('تم النسخ'); } catch { showToast('تعذّر النسخ، يُرجى النسخ يدوياً'); }
      }}><Icon name="copy" size={18} /></button>
    </div>
  );
}

/** بيانات الحساب المصرفي كما أدخلها المالك في لوحة الإدارة */
export function BankCard({ bank, amountText }: { bank: BankDetails; amountText?: string }) {
  return (
    <div className="bank-card">
      <div className="bank-head"><Icon name="bank" /> <strong>بيانات التحويل</strong></div>
      <CopyRow label="المصرف" value={bank.bankName} />
      <CopyRow label="اسم صاحب الحساب" value={bank.accountName} />
      <CopyRow label="رقم الحساب" value={bank.accountNumber} />
      <CopyRow label="IBAN" value={bank.iban} />
      {amountText && <p className="sm">المبلغ المطلوب: <strong>{amountText}</strong></p>}
      {bank.instructions && <p className="sm pre">{bank.instructions}</p>}
    </div>
  );
}

/** إرفاق صورة إثبات التحويل (إجباري) + رقم الحوالة (اختياري) مع ضغط الصورة في المتصفح */
export function ProofInputs({ transferRef, onRef, proof, onProof }: {
  transferRef: string; onRef: (v: string) => void; proof: string | null; onProof: (v: string | null) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <div className="stack sm-gap">
      <label className="field"><span>رقم الحوالة / المرجع (اختياري)</span>
        <input dir="ltr" maxLength={64} value={transferRef} onChange={(e) => onRef(e.target.value)} placeholder="مثال: 123456" />
      </label>
      <input ref={input} type="file" accept="image/*" hidden onChange={async (e) => {
        const f = e.target.files?.[0]; e.target.value = ''; if (!f) return;
        setBusy(true); setErr(null);
        try { onProof(await compressImage(f, { maxDim: 1400, maxBytes: 700_000 })); }
        catch (x) { setErr(x instanceof ImageError ? x.message : 'تعذّرت قراءة الصورة، يُرجى اختيار صورة أخرى'); }
        finally { setBusy(false); }
      }} />
      {proof ? (
        <div className="proof-preview">
          <img src={proof} alt="صورة إثبات الحوالة" />
          <button type="button" className="btn btn-outline btn-sm" onClick={() => onProof(null)}><Icon name="trash" size={16} /> إزالة الصورة</button>
        </div>
      ) : (
        <button type="button" className="btn btn-outline btn-sm" disabled={busy} onClick={() => input.current?.click()}>
          <Icon name="image" size={18} /> {busy ? 'جارٍ تجهيز الصورة…' : 'إرفاق صورة إيصال التحويل'}
        </button>
      )}
      {err && <small className="err">{err}</small>}
    </div>
  );
}
