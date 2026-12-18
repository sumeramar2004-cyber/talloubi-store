import { useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { placeOrder, StockError, authErrorMessage } from '../lib/api';
import { formatPrice, validateDelivery } from '../lib/logic';
import { useStore } from '../lib/store';
import type { DeliveryInfo } from '../lib/types';

const CITIES = ['طرابلس', 'بنغازي', 'مصراتة', 'الزاوية', 'زليتن', 'الخمس', 'صبراتة', 'غريان', 'سرت', 'البيضاء', 'طبرق', 'درنة', 'سبها', 'أخرى'];

export function Checkout() {
  const { cart, subtotal, user, clearCart, reloadCatalog } = useStore();
  const nav = useNavigate();
  const [d, setD] = useState<DeliveryInfo>({ name: user?.name ?? '', phone: user?.phone ?? '', city: '', address: '', notes: '' });
  const [errors, setErrors] = useState<Partial<Record<keyof DeliveryInfo, string>>>({});
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<string | null>(null);

  if (!cart.length) return <Navigate to="/cart" replace />;

  const set = (k: keyof DeliveryInfo) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement | HTMLTextAreaElement>) => setD({ ...d, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validateDelivery(d); setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true); setFail(null);
    try {
      const order = await placeOrder(cart, { ...d, name: d.name.trim(), phone: d.phone.replace(/\s/g, '') }, user?.uid ?? null);
      clearCart(); void reloadCatalog();
      nav(`/order/${order.id}`, { replace: true, state: { order } });
    } catch (err) {
      setFail(err instanceof StockError ? err.message : authErrorMessage(err));
    } finally { setBusy(false); }
  };

  return (
    <form className="page fade form" onSubmit={submit} noValidate>
      <div className="steps" aria-hidden="true"><span className="on" /><span className="on" /><span /></div>
      {!user && <p className="note">عندك حساب؟ <Link to="/login?next=/checkout">سجّل دخولك</Link> لتتابع طلبك بسهولة، أو أكمل كزائر.</p>}

      <h2>بيانات التوصيل</h2>
      <Field label="الاسم الكامل" error={errors.name}><input autoComplete="name" value={d.name} onChange={set('name')} /></Field>
      <Field label="رقم الهاتف" error={errors.phone}><input type="tel" inputMode="tel" dir="ltr" autoComplete="tel" placeholder="09X XXX XXXX" value={d.phone} onChange={set('phone')} /></Field>
      <Field label="المدينة" error={errors.city}>
        <select value={d.city} onChange={set('city')}><option value="">اختر المدينة</option>{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
      </Field>
      <Field label="العنوان بالتفصيل" error={errors.address}><input autoComplete="street-address" placeholder="المنطقة، الشارع، أقرب معلم" value={d.address} onChange={set('address')} /></Field>
      <Field label="ملاحظات (اختياري)"><textarea rows={2} value={d.notes} onChange={set('notes')} /></Field>

      <h2>طريقة الدفع</h2>
      <div className="pay on"><span className="radio" /><span><strong>الدفع عند الاستلام</strong><small>تكلفة التوصيل تُؤكَّد معك قبل الشحن</small></span><Icon name="cash" /></div>

      <div className="summary">
        {cart.map((l) => <div key={l.productId + l.variantId}><span>{l.name} · {l.variantName} × {l.qty}</span><span>{formatPrice(l.price * l.qty)}</span></div>)}
        <div className="total"><span>المجموع</span><strong>{formatPrice(subtotal)}</strong></div>
        <small className="muted">لا يشمل التوصيل</small>
      </div>

      {fail && <p className="alert" role="alert">{fail}</p>}

      <div className="action-bar">
        <button type="submit" className="btn btn-brand grow press" disabled={busy}>{busy ? 'جارٍ إرسال الطلب…' : `تأكيد الطلب · ${formatPrice(subtotal)}`}</button>
      </div>
    </form>
  );
}

export function Field({ label, error, children }: { label: string; error?: string; children: React.ReactNode }) {
  return (
    <label className={error ? 'field has-err' : 'field'}>
      <span>{label}</span>
      {children}
      {error && <small className="err">{error}</small>}
    </label>
  );
}
