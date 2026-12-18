import { useEffect, useMemo, useRef, useState } from 'react';
import { Navigate, useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { CityPicker, initialCity, resolveCity } from '../components/CityPicker';
import { BankCard, ProofInputs } from '../components/Payment';
import { authErrorMessage, CheckoutChanged, getBank, listProducts, placeOrder, StockError, submitPayment } from '../lib/api';
import { availablePayments, formatPrice, isValidPhone, orderTotal, PAYMENT_LABEL, whatsappLink } from '../lib/logic';
import { useStore } from '../lib/store';
import type { BankDetails, PaymentMethod } from '../lib/types';
import { WHATSAPP } from '../lib/firebase';

interface Form { name: string; phone: string; address: string; notes: string; cityId: string; other: string }

export function Checkout() {
  const { cart, subtotal, user, authReady, clearCart, reloadCatalog, cities, settings, updateLine } = useStore();
  const nav = useNavigate();
  const init = initialCity(cities, user?.cityId, user?.city);
  const [f, setF] = useState<Form>({ name: user?.name ?? '', phone: user?.phone ?? '', address: '', notes: '', cityId: init.cityId, other: init.other });
  const [touchedCity, setTouchedCity] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [bank, setBank] = useState<BankDetails | null>(null);
  const [bankLoaded, setBankLoaded] = useState(false);
  const [payment, setPayment] = useState<PaymentMethod | null>(null);
  const [transferRef, setTransferRef] = useState('');
  const [proof, setProof] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  // بعد نجاح الطلب تُفرَّغ السلة؛ نمنع التحويل إلى صفحة السلة الفارغة قبل صفحة التأكيد
  const placed = useRef(false);

  useEffect(() => { void getBank().then((b) => { setBank(b); setBankLoaded(true); }); }, []);
  // المدن قد تصل بعد فتح الصفحة: نطبّق مدينة الحساب ما لم يغيّرها العميل
  useEffect(() => {
    if (touchedCity) return;
    const c = initialCity(cities, user?.cityId, user?.city);
    setF((x) => ({ ...x, cityId: c.cityId, other: c.other }));
  }, [cities, user, touchedCity]);

  const methods = useMemo(() => availablePayments(settings, bank), [settings, bank]);
  useEffect(() => { if (!payment || !methods.includes(payment)) setPayment(methods[0] ?? null); }, [methods, payment]);

  if (!authReady) return <div className="page"><div className="skel tall" /></div>;
  if (!user) return <Navigate to="/login?next=/checkout&reason=checkout" replace />;
  if (!cart.length && !placed.current) return <Navigate to="/cart" replace />;

  const city = f.cityId && f.cityId !== 'other' ? cities.find((c) => c.id === f.cityId && c.active) : undefined;
  const isOther = f.cityId === 'other';
  const fee = city ? city.fee : null;
  const total = orderTotal(subtotal, fee);
  const wa = settings.contact.whatsapp || WHATSAPP;
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setF({ ...f, [k]: e.target.value });

  const validate = () => {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 3) e.name = 'اكتب الاسم الكامل';
    if (!isValidPhone(f.phone)) e.phone = 'رقم هاتف غير صحيح (مثال: 0912345678)';
    if (!f.cityId) e.city = 'اختر المدينة';
    else if (isOther && f.other.trim().length < 2) e.other = 'اكتب اسم مدينتك';
    if (f.address.trim().length < 5) e.address = 'اكتب العنوان بالتفصيل';
    if (!payment) e.payment = 'اختر طريقة الدفع';
    return e;
  };

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validate(); setErrors(errs);
    if (Object.keys(errs).length) { setFail('راجع الحقول المطلوبة'); return; }
    setBusy(true); setFail(null);
    const c = resolveCity(cities, f.cityId, f.other);
    try {
      const order = await placeOrder({
        lines: cart, uid: user.uid, cityId: c.cityId, deliveryFee: fee, payment: payment!, transferRef,
        delivery: { name: f.name.trim(), phone: f.phone.replace(/[\s-]/g, ''), city: c.city, address: f.address.trim(), notes: f.notes.trim() },
      });
      let proofFailed = false;
      if (payment === 'bank' && proof) {
        try { Object.assign(order, await submitPayment(order, transferRef, proof)); } catch { proofFailed = true; }
      }
      placed.current = true;
      nav(`/order/${order.id}`, { replace: true, state: { order, proofFailed } });
      clearCart(); void reloadCatalog();
    } catch (err) {
      if (err instanceof CheckoutChanged) {
        // تحديث الأسعار في السلة من الكتالوج الحالي حتى يراجعها العميل
        const fresh = await listProducts().catch(() => []);
        void reloadCatalog();
        for (const l of cart) { const p = fresh.find((x) => x.id === l.productId); if (p && p.price !== l.price) updateLine(l.productId, l.variantId, { price: p.price }); }
        setFail(err.message);
      } else setFail(err instanceof StockError ? err.message : authErrorMessage(err));
    } finally { setBusy(false); }
  };

  return (
    <form className="page fade form" onSubmit={submit} noValidate>
      <div className="steps" aria-hidden="true"><span className="on" /><span className="on" /><span /></div>

      <h2>بيانات التوصيل</h2>
      <Field label="الاسم الكامل" error={errors.name}><input autoComplete="name" value={f.name} onChange={set('name')} /></Field>
      <Field label="رقم الهاتف" error={errors.phone}><input type="tel" inputMode="tel" dir="ltr" autoComplete="tel" placeholder="09X XXX XXXX" value={f.phone} onChange={set('phone')} /></Field>
      <CityPicker cities={cities} cityId={f.cityId} other={f.other} showFee errCity={errors.city} errOther={errors.other}
        onChange={(cityId, other) => { setTouchedCity(true); setF({ ...f, cityId, other }); }} />
      {city && <p className="fee-line"><Icon name="truck" size={18} /> سعر التوصيل إلى {city.name}: <strong>{formatPrice(city.fee)}</strong></p>}
      {isOther && (
        <div className="note other-city">
          <p>سعر التوصيل لهذه المدينة غير محدد في القائمة. تقدر تسأل عنه عبر واتساب، أو تكمل طلبك ونتواصل معك لتأكيد السعر قبل الشحن.</p>
          {wa && <a className="btn btn-outline btn-sm" target="_blank" rel="noreferrer"
            href={whatsappLink(wa, `مرحباً طلوبي، كم سعر التوصيل إلى ${f.other.trim() || 'مدينتي'}؟`)}><Icon name="whatsapp" size={18} /> اسأل عن سعر التوصيل</a>}
        </div>
      )}
      <Field label="العنوان بالتفصيل" error={errors.address}><input autoComplete="street-address" placeholder="المنطقة، الشارع، أقرب معلم" value={f.address} onChange={set('address')} /></Field>
      <Field label="ملاحظات (اختياري)"><textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>

      <h2>طريقة الدفع</h2>
      {!bankLoaded ? <div className="skel" /> : methods.length === 0 ? (
        <p className="alert">لا توجد طريقة دفع متاحة حالياً. تواصل معنا لإتمام طلبك.</p>
      ) : (
        <div className="stack sm-gap" role="radiogroup" aria-label="طريقة الدفع">
          {methods.map((m) => (
            <button type="button" key={m} role="radio" aria-checked={payment === m} className={payment === m ? 'pay on' : 'pay'} onClick={() => setPayment(m)}>
              <span className="radio" />
              <span><strong>{PAYMENT_LABEL[m]}</strong><small>{m === 'cod' ? 'ادفع نقداً عند استلام طلبك' : 'حوّل المبلغ ثم أرسل رقم الحوالة أو صورة الإثبات'}</small></span>
              <Icon name={m === 'cod' ? 'cash' : 'bank'} />
            </button>
          ))}
        </div>
      )}
      {errors.payment && <small className="err">{errors.payment}</small>}

      {payment === 'bank' && bank && (
        <div className="stack sm-gap">
          <BankCard bank={bank} amountText={total != null ? formatPrice(total) : `${formatPrice(subtotal)} + التوصيل بعد تأكيده`} />
          <ProofInputs transferRef={transferRef} onRef={setTransferRef} proof={proof} onProof={setProof} />
          <p className="note sm">اختيار التحويل لا يعني أن الطلب مدفوع: يبقى الطلب «قيد المراجعة» حتى نتأكد من وصول الحوالة. تقدر ترسل الإثبات الآن أو لاحقاً من صفحة «حسابي».</p>
        </div>
      )}

      <div className="summary">
        {cart.map((l) => <div key={l.productId + l.variantId}><span>{l.name} · {l.variantName} × {l.qty}</span><span>{formatPrice(l.price * l.qty)}</span></div>)}
        <div><span>المجموع</span><span>{formatPrice(subtotal)}</span></div>
        <div><span>التوصيل</span><span>{fee != null ? formatPrice(fee) : isOther ? 'يُحدَّد بعد التواصل' : 'اختر المدينة'}</span></div>
        <div className="total"><span>الإجمالي</span><strong>{total != null ? formatPrice(total) : `${formatPrice(subtotal)} + التوصيل`}</strong></div>
      </div>

      {fail && <p className="alert" role="alert">{fail}</p>}

      <div className="action-bar">
        <button type="submit" className="btn btn-brand grow press" disabled={busy || methods.length === 0}>
          {busy ? 'جارٍ إرسال الطلب…' : `تأكيد الطلب · ${formatPrice(total ?? subtotal)}${total == null ? ' + التوصيل' : ''}`}
        </button>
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
