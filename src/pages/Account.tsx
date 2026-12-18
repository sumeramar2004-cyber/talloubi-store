import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { EmptyState } from '../components/ProductCard';
import { CityPicker, initialCity, resolveCity } from '../components/CityPicker';
import { BankCard, ProofInputs } from '../components/Payment';
import { InstallApp } from '../components/InstallApp';
import {
  authErrorMessage, customerCancel, getBank, myOrders, profileIncomplete, resetPassword, saveProfile, signIn, signOut, signUp, submitPayment,
} from '../lib/api';
import {
  customerCanCancel, formatPrice, hasRole, isValidPhone, PAYMENT_LABEL, PAYMENT_STATUS_LABEL, paymentStatusOf, STATUS_LABEL, STATUS_STEPS, statusStep,
  validateSignup, whatsappLink, type SignupForm,
} from '../lib/logic';
import { useStore } from '../lib/store';
import type { BankDetails, Order, UserProfile } from '../lib/types';
import { Field } from './Checkout';
import { WHATSAPP } from '../lib/firebase';

/** رسائل تظهر أعلى صفحة الدخول عند التحويل إليها */
const REASONS: Record<string, string> = {
  cart: 'سجّل دخولك أو أنشئ حساباً أولاً لإضافة المنتجات إلى السلة.',
  checkout: 'سجّل دخولك أو أنشئ حساباً أولاً لإتمام الطلب.',
};

export function Login() {
  const { user, showToast, cities } = useStore();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [mode, setMode] = useState<'in' | 'up'>(params.get('mode') === 'up' ? 'up' : 'in');
  const [f, setF] = useState<SignupForm>({ name: '', email: '', password: '', phone: '', cityId: '', cityOther: '' });
  const [errs, setErrs] = useState<Partial<Record<keyof SignupForm, string>>>({});
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const rawNext = params.get('next') || '/account';
  const next = rawNext.startsWith('/') && !rawNext.startsWith('//') ? rawNext : '/account';
  const reason = REASONS[params.get('reason') ?? ''];

  // أثناء إنشاء الحساب ننتظر حفظ الملف قبل التحويل
  if (user && !busy) return <Navigate to={next} replace />;
  const set = (k: keyof SignupForm) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (mode === 'up') {
      const v = validateSignup(f); setErrs(v);
      if (Object.keys(v).length) return setErr('راجع الحقول المطلوبة');
    } else if (!f.email.trim() || !f.password) return setErr('اكتب البريد وكلمة المرور');
    setBusy(true);
    try {
      if (mode === 'in') await signIn(f.email, f.password);
      else {
        const c = resolveCity(cities, f.cityId, f.cityOther);
        await signUp({ name: f.name, email: f.email, password: f.password, phone: f.phone, city: c.city, cityId: c.cityId });
      }
      nav(next, { replace: true });
    } catch (x) { setErr(authErrorMessage(x)); } finally { setBusy(false); }
  };

  return (
    <form className="page fade form" onSubmit={submit} noValidate>
      <div className="auth-card">
        <img src="./brand/mascot.webp" alt="" className="auth-mascot" />
        <h1>{mode === 'in' ? 'أهلاً من جديد' : 'حساب جديد في طلوبي'}</h1>
        {reason ? <p className="note">{reason}</p> : <p className="muted">{mode === 'in' ? 'سجّل دخولك لتتابع طلباتك.' : 'تابع طلباتك واحفظ بياناتك للمرة الجاية.'}</p>}
        <div className="seg" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'in'} className={mode === 'in' ? 'on' : ''} onClick={() => { setMode('in'); setErr(null); }}>تسجيل الدخول</button>
          <button type="button" role="tab" aria-selected={mode === 'up'} className={mode === 'up' ? 'on' : ''} onClick={() => { setMode('up'); setErr(null); }}>إنشاء حساب</button>
        </div>
        {mode === 'up' && <Field label="الاسم الكامل" error={errs.name}><input autoComplete="name" value={f.name} onChange={set('name')} /></Field>}
        <Field label="البريد الإلكتروني" error={mode === 'up' ? errs.email : undefined}><input type="email" dir="ltr" autoComplete="email" value={f.email} onChange={set('email')} /></Field>
        <Field label="كلمة المرور" error={mode === 'up' ? errs.password : undefined}><input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} value={f.password} onChange={set('password')} /></Field>
        {mode === 'up' && (
          <>
            <Field label="رقم الهاتف" error={errs.phone}><input type="tel" dir="ltr" inputMode="tel" autoComplete="tel" placeholder="09X XXX XXXX" value={f.phone} onChange={set('phone')} /></Field>
            <CityPicker cities={cities} cityId={f.cityId} other={f.cityOther} errCity={errs.cityId} errOther={errs.cityOther}
              onChange={(cityId, cityOther) => setF({ ...f, cityId, cityOther })} />
          </>
        )}
        {err && <p className="alert" role="alert">{err}</p>}
        <button className="btn btn-brand btn-block" disabled={busy}>{busy ? 'لحظة…' : mode === 'in' ? 'دخول' : 'إنشاء الحساب'}</button>
        {mode === 'in' && (
          <button type="button" className="link-btn" onClick={async () => {
            if (!f.email) return setErr('اكتب بريدك أولاً');
            try { await resetPassword(f.email); showToast('أرسلنا رابط إعادة التعيين لبريدك'); } catch (x) { setErr(authErrorMessage(x)); }
          }}>نسيت كلمة المرور؟</button>
        )}
      </div>
    </form>
  );
}

/** إكمال أو تعديل بيانات الحساب: الاسم والهاتف والمدينة (إجبارية) */
export function ProfileForm({ user, onDone, title }: { user: UserProfile; onDone?: () => void; title: string }) {
  const { cities, showToast } = useStore();
  const init = initialCity(cities, user.cityId, user.city);
  const [f, setF] = useState({ name: user.name, phone: user.phone ?? '', cityId: init.cityId, other: init.other });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const v: Record<string, string> = {};
    if (f.name.trim().length < 3) v.name = 'اكتب اسمك الكامل (3 أحرف على الأقل)';
    if (!isValidPhone(f.phone)) v.phone = f.phone.trim() ? 'رقم هاتف غير صحيح (مثال: 0912345678)' : 'رقم الهاتف مطلوب';
    if (!f.cityId) v.city = 'اختر مدينتك';
    else if (f.cityId === 'other' && f.other.trim().length < 2) v.other = 'اكتب اسم مدينتك';
    setErrs(v); if (Object.keys(v).length) return;
    setBusy(true);
    try {
      const c = resolveCity(cities, f.cityId, f.other);
      await saveProfile(user, { name: f.name, phone: f.phone, city: c.city, cityId: c.cityId });
      showToast('تم حفظ بياناتك ✓'); onDone?.();
    } catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };
  return (
    <form className="form a-card pad" onSubmit={save} noValidate>
      <h3>{title}</h3>
      <Field label="الاسم الكامل" error={errs.name}><input autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="رقم الهاتف" error={errs.phone}><input type="tel" dir="ltr" inputMode="tel" placeholder="09X XXX XXXX" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      <CityPicker cities={cities} cityId={f.cityId} other={f.other} errCity={errs.city} errOther={errs.other} onChange={(cityId, other) => setF({ ...f, cityId, other })} />
      <button className="btn btn-brand btn-block" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ البيانات'}</button>
    </form>
  );
}

export function PaymentPill({ o }: { o: Order }) {
  const ps = paymentStatusOf(o);
  const cls = ps === 'paid' ? 'pill pill-ok' : ps === 'rejected' ? 'pill pill-dark' : ps === 'pending_review' ? 'pill pill-brand-soft' : 'pill pill-soft';
  return <span className={cls}>{PAYMENT_STATUS_LABEL[ps]}</span>;
}

/** المجموع والتوصيل والإجمالي كما حُفظت داخل الطلب */
export function OrderMoney({ o }: { o: Order }) {
  const fee = o.deliveryFee;
  const legacy = o.deliveryFee === undefined;
  return (
    <div className="money">
      <div><span>المنتجات</span><span>{formatPrice(o.subtotal)}</span></div>
      {!!o.discount && <div className="discount"><span>الخصم{o.couponCode ? ` (${o.couponCode})` : ''}</span><span>− {formatPrice(o.discount)}</span></div>}
      <div><span>التوصيل{o.delivery.city ? ` (${o.delivery.city})` : ''}</span><span>{legacy ? 'يُؤكَّد معك' : fee === null ? 'يُحدَّد قريباً' : formatPrice(fee ?? 0)}</span></div>
      <div className="total"><span>الإجمالي</span><strong>{o.total != null ? formatPrice(o.total) : `${formatPrice(o.subtotal - (o.discount ?? 0))} + التوصيل`}</strong></div>
    </div>
  );
}

export function OrderTrack({ o, children }: { o: Order; children?: React.ReactNode }) {
  const step = statusStep(o.status);
  return (
    <div className="order">
      <div className="order-top">
        <strong dir="ltr">#{o.number}</strong>
        <span className={o.status === 'cancelled' ? 'pill pill-dark' : 'pill pill-brand-soft'}>{STATUS_LABEL[o.status]}</span>
      </div>
      {o.status !== 'cancelled' && (
        <>
          <div className="track" aria-label={`حالة الطلب: ${STATUS_LABEL[o.status]}`}>
            {STATUS_STEPS.map((s, i) => <span key={s} className={i <= step ? 'on' : ''} />)}
          </div>
          <div className="track-labels"><span>استلمنا</span><span>تأكيد</span><span>تجهيز</span><span>في الطريق</span><span>وصل</span></div>
        </>
      )}
      <div className="order-pay">
        <span className="muted sm">{PAYMENT_LABEL[o.payment] ?? o.payment}</span>
        <PaymentPill o={o} />
      </div>
      {paymentStatusOf(o) === 'rejected' && o.paymentNote && <p className="alert sm">سبب الرفض: {o.paymentNote}</p>}
      <OrderMoney o={o} />
      <div className="order-foot">
        <span className="muted sm">{new Date(o.createdAt).toLocaleDateString('ar-LY')} · {o.lines.reduce((s, l) => s + l.qty, 0)} قطعة{o.hasPreorder ? ' · يتضمن حجزاً مسبقاً' : ''}</span>
      </div>
      {children}
    </div>
  );
}

/** أزرار العميل على الطلب: الفاتورة، والإلغاء قبل التأكيد */
function OrderActions({ o, onPatch }: { o: Order; onPatch: (p: Partial<Order>) => void }) {
  const { showToast } = useStore();
  const [busy, setBusy] = useState(false);
  return (
    <div className="order-actions">
      <Link to={`/invoice/${o.id}`} className="btn btn-outline btn-sm"><Icon name="print" size={16} /> الفاتورة</Link>
      {customerCanCancel(o) && (
        <button className="btn btn-outline btn-sm danger" disabled={busy} onClick={async () => {
          if (!window.confirm(`إلغاء الطلب #${o.number}؟`)) return;
          setBusy(true);
          try { onPatch(await customerCancel(o)); showToast('ألغينا طلبك'); } catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
        }}><Icon name="close" size={16} /> إلغاء الطلب</button>
      )}
    </div>
  );
}

/** العميل يرسل رقم الحوالة/صورة الإثبات لاحقاً — يبقى الطلب «قيد المراجعة» حتى تتحقق الإدارة */
function BankFollowUp({ o, bank, onSent }: { o: Order; bank: BankDetails | null; onSent: (patch: Partial<Order>) => void }) {
  const { showToast } = useStore();
  const [open, setOpen] = useState(false);
  const [ref, setRef] = useState(o.transferRef ?? '');
  const [proof, setProof] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const ps = paymentStatusOf(o);
  if (o.payment !== 'bank' || ps === 'paid' || o.status === 'cancelled') return null;
  if (!open) {
    return <button className="btn btn-outline btn-sm btn-block" onClick={() => setOpen(true)}>
      <Icon name="bank" size={18} /> {ps === 'pending_review' ? 'تعديل بيانات الحوالة' : 'إرسال إثبات الحوالة'}
    </button>;
  }
  return (
    <div className="stack sm-gap">
      {bank && <BankCard bank={bank} amountText={o.total != null ? formatPrice(o.total) : undefined} />}
      <ProofInputs transferRef={ref} onRef={setRef} proof={proof} onProof={setProof} />
      <button className="btn btn-brand btn-sm btn-block" disabled={busy} onClick={async () => {
        setBusy(true);
        try { const patch = await submitPayment(o, ref, proof); onSent(patch); setOpen(false); setProof(null); showToast('أرسلنا بيانات الحوالة للمراجعة ✓'); }
        catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
      }}>{busy ? 'جارٍ الإرسال…' : 'إرسال للمراجعة'}</button>
    </div>
  );
}

export function OrderDone() {
  const { id } = useParams();
  const { settings } = useStore();
  const { state } = useLocation() as { state?: { order?: Order; proofFailed?: boolean } };
  const o = state?.order;
  const wa = settings.contact.whatsapp || WHATSAPP;
  const msg = !o ? 'بنتواصل معك لتأكيد الطلب.'
    : o.payment === 'bank' ? (paymentStatusOf(o) === 'pending_review' ? 'استلمنا بيانات الحوالة، وطلبك قيد المراجعة حتى نتأكد من وصولها.' : 'حوّل المبلغ ثم أرسل رقم الحوالة أو صورة الإثبات من صفحة «حسابي».')
      : o.deliveryFee === null ? 'بنتواصل معك لتأكيد الطلب وتحديد سعر التوصيل لمدينتك.' : 'بنتواصل معك لتأكيد الطلب.';
  return (
    <div className="page fade done">
      <img src="./brand/mascot.webp" alt="طلوبي يحتفل بطلبك" className="done-mascot bob" />
      <h1>تم استلام طلبك!</h1>
      <p className="muted">{o ? <>رقم الطلب <strong dir="ltr">#{o.number}</strong> · </> : null}{msg}</p>
      {state?.proofFailed && <p className="alert">تعذّر رفع صورة الإثبات. يمكنك إرسالها من صفحة «حسابي».</p>}
      {o && <OrderTrack o={o} />}
      <div className="stack">
        <Link to="/account" className="btn btn-brand btn-block">تتبّع طلباتي</Link>
        {wa && <a className="btn btn-outline btn-block" target="_blank" rel="noreferrer"
          href={whatsappLink(wa, `مرحباً طلوبي، طلبي رقم ${o?.number ?? id}`)}>تواصل معنا عبر واتساب</a>}
      </div>
    </div>
  );
}

export function Account() {
  const { user, authReady } = useStore();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [bank, setBank] = useState<BankDetails | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const [editing, setEditing] = useState(false);

  useEffect(() => {
    if (!user) return;
    myOrders(user.uid).then((list) => {
      setOrders(list);
      if (list.some((o) => o.payment === 'bank' && paymentStatusOf(o) !== 'paid')) void getBank().then(setBank);
    }).catch((e) => { setErr(authErrorMessage(e)); setOrders([]); });
  }, [user]);

  if (!authReady) return <div className="page"><div className="skel tall" /></div>;
  if (!user) {
    return (
      <div className="page fade">
        <EmptyState title="حسابك في طلوبي" text="سجّل دخولك لتتابع طلباتك وطلباتك المسبقة."
          action={<div className="stack"><Link to="/login" className="btn btn-brand btn-block">تسجيل الدخول</Link><Link to="/login?mode=up" className="btn btn-outline btn-block">إنشاء حساب جديد</Link></div>} />
      </div>
    );
  }

  const incomplete = profileIncomplete(user);
  const patchOrder = (id: string) => (patch: Partial<Order>) => setOrders((l) => l?.map((o) => (o.id === id ? { ...o, ...patch } : o)) ?? l);
  const pre = orders?.filter((o) => o.hasPreorder) ?? [];
  return (
    <div className="page fade">
      <div className="me">
        <span className="avatar">{(user.name || user.email).trim().charAt(0).toUpperCase()}</span>
        <span><strong>أهلاً {user.name || ''}</strong><small className="muted">{user.email}{user.city ? ` · ${user.city}` : ''}</small></span>
        {!incomplete && <button className="icon-btn" aria-label="تعديل بياناتي" onClick={() => setEditing((x) => !x)}><Icon name="edit" size={18} /></button>}
      </div>

      {incomplete && <ProfileForm user={user} title="أكمل بياناتك (الاسم والهاتف والمدينة)" />}
      {!incomplete && editing && <ProfileForm user={user} title="تعديل بياناتي" onDone={() => setEditing(false)} />}

      {hasRole(user.role, 'staff') && (
        <Link to="/admin" className="admin-link press"><Icon name="shield" /> <span>لوحة الإدارة<small>{{ owner: 'المالك', admin: 'مدير', staff: 'موظف', customer: '' }[user.role]}</small></span><Icon name="arrow" size={18} /></Link>
      )}

      <Link to="/favorites" className="menu-row"><Icon name="heart" /> المفضّلة</Link>
      <InstallApp />

      <h2 className="h2" id="orders">طلباتي</h2>
      {err && <p className="alert">{err}</p>}
      {orders === null ? <div className="skel" /> : orders.length ? (
        <div className="stack">{orders.map((o) => <OrderTrack key={o.id} o={o}><BankFollowUp o={o} bank={bank} onSent={patchOrder(o.id)} /><OrderActions o={o} onPatch={patchOrder(o.id)} /></OrderTrack>)}</div>
      ) : <p className="muted">لا توجد طلبات بعد. <Link to="/shop">ابدأ التسوق</Link></p>}

      {pre.length > 0 && (<><h2 className="h2">طلباتي المسبقة</h2><div className="stack">{pre.map((o) => <OrderTrack key={o.id} o={o} />)}</div></>)}

      <button className="menu-row danger" onClick={() => void signOut()}><Icon name="logout" /> تسجيل الخروج</button>
    </div>
  );
}
