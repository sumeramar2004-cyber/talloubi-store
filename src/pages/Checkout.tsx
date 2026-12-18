import { useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Img } from '../components/Img';
import { Talloubi } from '../components/Talloubi';
import { EmptyState } from '../components/ProductCard';
import { CityPicker, initialCity, resolveCity } from '../components/CityPicker';
import { authErrorMessage, CheckoutChanged, getBank, getCoupon, listProducts, newOrderId, placeOrder, saveAddresses, StockError } from '../lib/api';
import {
  availablePayments, complementProducts, couponDiscount, formatPrice, isValidPhone, normalizeCode, orderTotal, PAYMENT_LABEL, whatsappLink,
} from '../lib/logic';
import { useStore } from '../lib/store';
import type { Address, BankDetails, Coupon, PaymentMethod } from '../lib/types';
import { WHATSAPP } from '../lib/firebase';
import { Suggestions } from './Orders';

interface Form { name: string; phone: string; phone2: string; address: string; notes: string; cityId: string; other: string }

/** يملأ النموذج من عنوان محفوظ */
function fromAddress(a: Address, cities: import('../lib/types').City[]): Partial<Form> {
  const c = initialCity(cities, a.cityId, a.city);
  return { name: a.name, phone: a.phone, address: a.address, notes: a.notes, cityId: c.cityId, other: c.other };
}

export function Checkout() {
  const { cart, subtotal, user, authReady, cartReady, clearCart, reloadCatalog, cities, settings, updateLine, products } = useStore();
  const nav = useNavigate();
  const init = initialCity(cities, user?.cityId, user?.city);
  const [f, setF] = useState<Form>({ name: user?.name ?? '', phone: user?.phone ?? '', phone2: user?.phone2 ?? '', address: '', notes: '', cityId: init.cityId, other: init.other });
  const [addrId, setAddrId] = useState<string>('');
  const [saveAddr, setSaveAddr] = useState(true);
  const [touchedCity, setTouchedCity] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [bank, setBank] = useState<BankDetails | null>(null);
  const [bankLoaded, setBankLoaded] = useState(false);
  const [payment, setPayment] = useState<PaymentMethod | null>(null);
  const [busy, setBusy] = useState(false);
  const [fail, setFail] = useState<string | null>(null);
  const [step, setStep] = useState<'details' | 'review'>('details');
  // بعد نجاح الطلب تُفرَّغ السلة؛ نمنع التحويل إلى صفحة الطلبات الفارغة قبل صفحة النجاح
  const placed = useRef(false);
  // معرّف ثابت لهذه المحاولة: الضغط المتكرر على «تأكيد الطلب» لا ينشئ طلباً مكرراً
  const orderId = useRef(newOrderId());
  const [codeInput, setCodeInput] = useState('');
  const [coupon, setCoupon] = useState<Coupon | null>(null);
  const [codeMsg, setCodeMsg] = useState<string | null>(null);
  const [codeBusy, setCodeBusy] = useState(false);
  const addresses = user?.addresses ?? [];

  // عند فتح الصفحة مباشرة (تحديث) يصل الحساب بعد أول رسم: نملأ البيانات إن كانت فارغة، ونختار العنوان الافتراضي
  useEffect(() => {
    if (!user) return;
    const def = user.addresses?.find((a) => a.id === user.defaultAddress) ?? user.addresses?.[0];
    if (def && !addrId) { setAddrId(def.id); setF((x) => ({ ...x, ...fromAddress(def, cities), phone2: x.phone2 || user.phone2 || '' })); setTouchedCity(true); return; }
    setF((x) => ({ ...x, name: x.name || user.name || '', phone: x.phone || user.phone || '', phone2: x.phone2 || user.phone2 || '' }));
  }, [user, cities]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { void getBank().then((b) => { setBank(b); setBankLoaded(true); }); }, []);
  // المدن قد تصل بعد فتح الصفحة: نطبّق مدينة الحساب ما لم يغيّرها العميل
  useEffect(() => {
    if (touchedCity) return;
    const c = initialCity(cities, user?.cityId, user?.city);
    setF((x) => ({ ...x, cityId: c.cityId, other: c.other }));
  }, [cities, user, touchedCity]);

  const methods = useMemo(() => availablePayments(settings, bank), [settings, bank]);
  useEffect(() => { if (!payment || !methods.includes(payment)) setPayment(methods[0] ?? null); }, [methods, payment]);
  const suggest = useMemo(() => complementProducts(cart, products, 4), [cart, products]);
  useEffect(() => { window.scrollTo({ top: 0 }); }, [step]);

  if (!authReady || (user && !cartReady)) return <div className="page"><div className="skel tall" /></div>;
  if (!user) return <Navigate to="/login?next=/checkout&reason=checkout" replace />;
  if (!cart.length && !placed.current) return <Navigate to="/orders" replace />;
  if (user.banned) {
    return <div className="page"><EmptyState mood="sorry" title="تم إيقاف إرسال الطلبات من حسابك مؤقتاً" text="يُرجى التواصل معنا عبر واتساب لمعرفة السبب والمساعدة." /></div>;
  }

  const city = f.cityId && f.cityId !== 'other' ? cities.find((c) => c.id === f.cityId && c.active) : undefined;
  const isOther = f.cityId === 'other';
  const fee = city ? city.fee : null;
  const cd = coupon ? couponDiscount(coupon, subtotal) : { discount: 0 };
  const discount = coupon && !cd.error ? cd.discount : 0;
  const total = orderTotal(subtotal, fee, discount);
  const totalText = total != null ? formatPrice(total) : `${formatPrice(subtotal - discount)} + رسوم التوصيل`;
  const applyCode = async () => {
    const code = normalizeCode(codeInput);
    if (!code) { setCodeMsg('أدخل كود الخصم أولاً'); return; }
    setCodeBusy(true); setCodeMsg(null);
    const c = await getCoupon(code);
    const res = couponDiscount(c, subtotal);
    setCodeBusy(false);
    if (res.error) { setCoupon(null); setCodeMsg(res.error); return; }
    setCoupon(c); setCodeInput(code); setCodeMsg(null);
  };
  const wa = settings.contact.whatsapp || WHATSAPP;
  const set = (k: keyof Form) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => { setF({ ...f, [k]: e.target.value }); };

  const validate = () => {
    const e: Record<string, string> = {};
    if (f.name.trim().length < 3) e.name = 'أدخل الاسم الكامل للمستلم';
    if (!isValidPhone(f.phone)) e.phone = 'رقم الهاتف غير صحيح، أدخله بالصيغة 0912345678';
    if (f.phone2.trim() && !isValidPhone(f.phone2)) e.phone2 = 'الرقم الإضافي غير صحيح';
    if (!f.cityId) e.city = 'اختر المدينة لحساب رسوم التوصيل';
    else if (isOther && f.other.trim().length < 2) e.other = 'أدخل اسم المدينة';
    if (f.address.trim().length < 5) e.address = 'أدخل العنوان بتفاصيل كافية لتسهيل التوصيل';
    if (!payment) e.payment = 'اختر طريقة الدفع';
    return e;
  };

  const toReview = (e: React.FormEvent) => {
    e.preventDefault();
    const errs = validate(); setErrors(errs);
    if (Object.keys(errs).length) { setFail('يُرجى استكمال الحقول المشار إليها'); return; }
    setFail(null); setStep('review');
  };

  const confirm = async () => {
    if (busy) return;
    setBusy(true); setFail(null);
    const c = resolveCity(cities, f.cityId, f.other);
    const delivery = { name: f.name.trim(), phone: f.phone.replace(/[\s-]/g, ''), city: c.city, address: f.address.trim(), notes: f.notes.trim() };
    try {
      const order = await placeOrder({
        lines: cart, uid: user.uid, cityId: c.cityId, deliveryFee: fee, payment: payment!, transferRef: '',
        couponCode: discount > 0 ? coupon!.code : '', discount, orderId: orderId.current, actorName: user.name, phone2: f.phone2,
        delivery,
      });
      // حفظ العنوان الجديد في الحساب (لا يوقف الطلب إن تعذّر)
      if (!addrId && saveAddr && addresses.length < 10) {
        const a: Address = { id: `a${Date.now().toString(36)}`, label: addresses.length ? `عنوان ${addresses.length + 1}` : 'المنزل', ...delivery, cityId: c.cityId, notes: delivery.notes ?? '' };
        void saveAddresses(user, [...addresses, a], user.defaultAddress || a.id).catch(() => {});
      }
      placed.current = true;
      nav(`/order/${order.id}`, { replace: true, state: { order } });
      clearCart(); void reloadCatalog();
    } catch (err) {
      setStep('details');
      if (err instanceof CheckoutChanged) {
        // تحديث الأسعار من الكتالوج الحالي حتى يراجعها العميل
        const fresh = await listProducts().catch(() => []);
        void reloadCatalog();
        for (const l of cart) { const p = fresh.find((x) => x.id === l.productId); if (p && p.price !== l.price) updateLine(l.productId, l.variantId, { price: p.price }); }
        if (coupon) { setCoupon(null); setCodeMsg('يُرجى تطبيق كود الخصم مجدداً'); }
        setFail(err.message);
      } else setFail(err instanceof StockError ? err.message : authErrorMessage(err));
    } finally { setBusy(false); }
  };

  if (step === 'review') {
    return (
      <div className="page fade form">
        <div className="steps" aria-hidden="true"><span className="on" /><span className="on" /><span className="on" /></div>
        <div className="mood-card soft"><Talloubi mood="think" size="xs" /><div><h2>مراجعة الطلب</h2><p>تحقق من المنتجات وبيانات التوصيل قبل تأكيد الطلب.</p></div></div>
        <div className="a-card pad">
          <ul className="lines compact">
            {cart.map((l) => (
              <li key={l.productId + l.variantId} className="line">
                <Img src={l.image} alt="" />
                <div className="line-body"><strong>{l.name}</strong><small>{l.variantName} · {l.qty} × {formatPrice(l.price)}</small></div>
                <span className="price">{formatPrice(l.price * l.qty)}</span>
              </li>
            ))}
          </ul>
        </div>
        <div className="a-card pad">
          <div className="kv"><span>المستلم</span><span>{f.name} · <span dir="ltr">{f.phone}</span>{f.phone2 ? <> · <span dir="ltr">{f.phone2}</span></> : null}</span></div>
          <div className="kv"><span>العنوان</span><span>{city?.name ?? f.other} — {f.address}</span></div>
          {f.notes && <div className="kv"><span>ملاحظات</span><span>{f.notes}</span></div>}
          <div className="kv"><span>الدفع</span><span>{payment ? PAYMENT_LABEL[payment] : ''}</span></div>
          <button type="button" className="link-btn sm" onClick={() => setStep('details')}>تعديل البيانات</button>
        </div>
        {payment === 'bank' && <p className="note sm">بعد تأكيد الطلب تظهر بيانات الحساب المصرفي لتحويل المبلغ وإرفاق صورة الإيصال. يُعدّ الطلب مدفوعاً بعد التحقق من وصول المبلغ.</p>}
        <div className="summary">
          <div><span>المنتجات</span><span>{formatPrice(subtotal)}</span></div>
          {discount > 0 && <div className="discount"><span>الخصم ({coupon!.code})</span><span>− {formatPrice(discount)}</span></div>}
          <div><span>التوصيل</span><span>{fee != null ? formatPrice(fee) : 'تُحدَّد بالتواصل معك'}</span></div>
          <div className="total"><span>الإجمالي</span><strong>{totalText}</strong></div>
        </div>
        {fail && <p className="alert" role="alert">{fail}</p>}
        <div className="action-bar">
          <button type="button" className="btn btn-brand grow press" disabled={busy} onClick={() => void confirm()}>
            {busy ? 'جارٍ إرسال الطلب…' : `تأكيد الطلب · ${totalText}`}
          </button>
        </div>
      </div>
    );
  }

  return (
    <form className="page fade form" onSubmit={toReview} noValidate>
      <div className="steps" aria-hidden="true"><span className="on" /><span className="on" /><span /></div>

      <h2>عنوان التوصيل</h2>
      {addresses.length > 0 && (
        <div className="addr-pick" role="radiogroup" aria-label="العناوين المحفوظة">
          {addresses.map((a) => (
            <button type="button" key={a.id} role="radio" aria-checked={addrId === a.id} className={addrId === a.id ? 'addr on' : 'addr'}
              onClick={() => { setAddrId(a.id); setTouchedCity(true); setF({ ...f, ...fromAddress(a, cities) }); }}>
              <span className="radio" />
              <span><strong>{a.label}</strong><small>{a.city} — {a.address}</small></span>
            </button>
          ))}
          <button type="button" role="radio" aria-checked={addrId === ''} className={addrId === '' ? 'addr on' : 'addr'}
            onClick={() => { setAddrId(''); setF({ ...f, address: '', notes: '' }); }}>
            <span className="radio" /><span><strong>عنوان جديد</strong><small>إضافة عنوان توصيل آخر</small></span>
          </button>
        </div>
      )}
      <Field label="الاسم الكامل" error={errors.name}><input autoComplete="name" value={f.name} onChange={set('name')} /></Field>
      <div className="row2">
        <Field label="رقم الهاتف" error={errors.phone}><input type="tel" inputMode="tel" dir="ltr" autoComplete="tel" placeholder="09X XXX XXXX" value={f.phone} onChange={set('phone')} /></Field>
        <Field label="رقم إضافي (اختياري)" error={errors.phone2}><input type="tel" inputMode="tel" dir="ltr" placeholder="09X XXX XXXX" value={f.phone2} onChange={set('phone2')} /></Field>
      </div>
      <CityPicker cities={cities} cityId={f.cityId} other={f.other} showFee errCity={errors.city} errOther={errors.other}
        onChange={(cityId, other) => { setTouchedCity(true); setF({ ...f, cityId, other }); }} />
      {city && <p className="fee-line"><Icon name="truck" size={18} /> سعر التوصيل إلى {city.name}: <strong>{formatPrice(city.fee)}</strong></p>}
      {isOther && (
        <div className="note other-city">
          <p>رسوم التوصيل لهذه المدينة غير محددة في القائمة. يمكنك الاستفسار عنها عبر واتساب، أو إكمال الطلب وسنتواصل معك لتأكيدها قبل الشحن.</p>
          {wa && <a className="btn btn-outline btn-sm" target="_blank" rel="noreferrer"
            href={whatsappLink(wa, `السلام عليكم، أود معرفة رسوم التوصيل إلى ${f.other.trim() || 'مدينتي'}`)}><Icon name="whatsapp" size={18} /> الاستفسار عن رسوم التوصيل</a>}
        </div>
      )}
      <Field label="العنوان بالتفصيل" error={errors.address}><input autoComplete="street-address" placeholder="المنطقة، الشارع، أقرب معلم" value={f.address} onChange={set('address')} /></Field>
      <Field label="ملاحظات (اختياري)"><textarea rows={2} value={f.notes} onChange={set('notes')} /></Field>
      {!addrId && addresses.length < 10 && (
        <label className="switch-row sm"><span>حفظ العنوان في حسابي</span><input type="checkbox" checked={saveAddr} onChange={(e) => setSaveAddr(e.target.checked)} /></label>
      )}

      <h2>طريقة الدفع</h2>
      {!bankLoaded ? <div className="skel" /> : methods.length === 0 ? (
        <p className="alert">لا تتوفر طريقة دفع حالياً. يُرجى التواصل معنا عبر واتساب لإتمام طلبك.</p>
      ) : (
        <div className="stack sm-gap" role="radiogroup" aria-label="طريقة الدفع">
          {methods.map((m) => (
            <button type="button" key={m} role="radio" aria-checked={payment === m} className={payment === m ? 'pay on' : 'pay'} onClick={() => setPayment(m)}>
              <span className="radio" />
              <span><strong>{PAYMENT_LABEL[m]}</strong><small>{m === 'cod' ? 'ادفع نقداً عند استلام الطلب' : 'حوّل المبلغ بعد تأكيد الطلب وأرفق صورة الإيصال'}</small></span>
              <Icon name={m === 'cod' ? 'cash' : 'bank'} />
            </button>
          ))}
        </div>
      )}
      {errors.payment && <small className="err">{errors.payment}</small>}

      <h2>كود الخصم</h2>
      {coupon && !cd.error ? (
        <div className="coupon-on"><Icon name="tag" size={18} /> <span>تم تطبيق الكود <strong dir="ltr">{coupon.code}</strong> · خصم {formatPrice(discount)}</span>
          <button type="button" className="link-btn" onClick={() => { setCoupon(null); setCodeInput(''); }}>إزالة</button></div>
      ) : (
        <div className="coupon-row">
          <input dir="ltr" aria-label="كود الخصم" placeholder="أدخل الكود إن وُجد" value={codeInput} onChange={(e) => setCodeInput(e.target.value)}
            onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); void applyCode(); } }} />
          <button type="button" className="btn btn-outline btn-sm" disabled={codeBusy} onClick={() => void applyCode()}>{codeBusy ? '…' : 'تطبيق'}</button>
        </div>
      )}
      {(codeMsg || (coupon && cd.error)) && <small className="err">{codeMsg ?? cd.error}</small>}

      <div className="summary">
        <div><span>المنتجات ({cart.reduce((s, l) => s + l.qty, 0)})</span><span>{formatPrice(subtotal)}</span></div>
        {discount > 0 && <div className="discount"><span>الخصم ({coupon!.code})</span><span>− {formatPrice(discount)}</span></div>}
        <div><span>التوصيل</span><span>{fee != null ? formatPrice(fee) : isOther ? 'تُحدَّد بالتواصل معك' : 'اختر المدينة'}</span></div>
        <div className="total"><span>الإجمالي</span><strong>{totalText}</strong></div>
        <Link to="/orders?tab=cart" className="link-btn sm">تعديل المنتجات والكميات</Link>
      </div>

      {suggest.length > 0 && <Suggestions title="قد تحتاج أيضاً" list={suggest} />}

      {fail && <p className="alert" role="alert">{fail}</p>}

      <div className="action-bar">
        <button type="submit" className="btn btn-brand grow press" disabled={methods.length === 0}>متابعة إلى مراجعة الطلب</button>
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
