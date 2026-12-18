import { useEffect, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import { EmptyState } from '../components/ProductCard';
import { CityPicker, initialCity, resolveCity } from '../components/CityPicker';
import { InstallApp } from '../components/InstallApp';
import { Talloubi } from '../components/Talloubi';
import { authErrorMessage, profileIncomplete, resetPassword, saveProfile, signIn, signOut, signUp, watchMyOrders } from '../lib/api';
import { formatPrice, isTeamRole, isValidPhone, paymentLabel, paymentStatusOf, validateSignup, type SignupForm } from '../lib/logic';
import { useStore } from '../lib/store';
import type { Order, UserProfile } from '../lib/types';
import { Field } from './Checkout';

/** رسائل تظهر أعلى صفحة الدخول عند التحويل إليها */
const REASONS: Record<string, string> = {
  cart: 'سجّل الدخول أو أنشئ حساباً لإضافة المنتجات إلى طلبك.',
  checkout: 'سجّل الدخول أو أنشئ حساباً لإتمام الطلب.',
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
      if (Object.keys(v).length) return setErr('يُرجى استكمال الحقول المشار إليها');
    } else if (!f.email.trim() || !f.password) return setErr('أدخل البريد الإلكتروني وكلمة المرور');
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
        <Talloubi mood={mode === 'in' ? 'wave' : 'happy'} size="sm" say={mode === 'in' ? 'مرحباً بعودتك' : 'أهلاً بك'} />
        <h1>{mode === 'in' ? 'تسجيل الدخول' : 'إنشاء حساب في طلوبي'}</h1>
        {reason ? <p className="note">{reason}</p> : <p className="muted">{mode === 'in' ? 'سجّل الدخول لمتابعة طلباتك.' : 'تابع طلباتك واحفظ عناوين التوصيل في حساب واحد.'}</p>}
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
        <button className="btn btn-brand btn-block" disabled={busy}>{busy ? 'جارٍ التنفيذ…' : mode === 'in' ? 'تسجيل الدخول' : 'إنشاء الحساب'}</button>
        {mode === 'in' && (
          <button type="button" className="link-btn" onClick={async () => {
            if (!f.email) return setErr('أدخل بريدك الإلكتروني لإرسال رابط إعادة تعيين كلمة المرور');
            try { await resetPassword(f.email); showToast('تم إرسال رابط إعادة التعيين إلى بريدك الإلكتروني. تحقق أيضاً من الرسائل غير المرغوب فيها'); } catch (x) { setErr(authErrorMessage(x)); }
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
  const [f, setF] = useState({ name: user.name, phone: user.phone ?? '', phone2: user.phone2 ?? '', cityId: init.cityId, other: init.other });
  const [errs, setErrs] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const v: Record<string, string> = {};
    if (f.name.trim().length < 3) v.name = 'أدخل الاسم الكامل (3 أحرف على الأقل)';
    if (!isValidPhone(f.phone)) v.phone = f.phone.trim() ? 'رقم الهاتف غير صحيح، أدخله بالصيغة 0912345678' : 'رقم الهاتف مطلوب';
    if (f.phone2.trim() && !isValidPhone(f.phone2)) v.phone2 = 'الرقم الإضافي غير صحيح';
    if (!f.cityId) v.city = 'اختر المدينة';
    else if (f.cityId === 'other' && f.other.trim().length < 2) v.other = 'أدخل اسم المدينة';
    setErrs(v); if (Object.keys(v).length) return;
    setBusy(true);
    try {
      const c = resolveCity(cities, f.cityId, f.other);
      await saveProfile(user, { name: f.name, phone: f.phone, phone2: f.phone2, city: c.city, cityId: c.cityId });
      showToast('تم حفظ بياناتك'); onDone?.();
    } catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };
  return (
    <form className="form a-card pad" onSubmit={save} noValidate>
      <h3>{title}</h3>
      <Field label="الاسم الكامل" error={errs.name}><input autoComplete="name" value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="رقم الهاتف الأساسي" error={errs.phone}><input type="tel" dir="ltr" inputMode="tel" placeholder="09X XXX XXXX" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      <Field label="رقم إضافي (اختياري)" error={errs.phone2}><input type="tel" dir="ltr" inputMode="tel" placeholder="09X XXX XXXX" value={f.phone2} onChange={(e) => setF({ ...f, phone2: e.target.value })} /></Field>
      <CityPicker cities={cities} cityId={f.cityId} other={f.other} errCity={errs.city} errOther={errs.other} onChange={(cityId, other) => setF({ ...f, cityId, other })} />
      <button className="btn btn-brand btn-block" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ البيانات'}</button>
    </form>
  );
}

export function PaymentPill({ o }: { o: Order }) {
  const ps = paymentStatusOf(o);
  const cls = ps === 'paid' ? 'pill pill-ok' : ps === 'rejected' ? 'pill pill-dark' : ps === 'pending_review' ? 'pill pill-brand-soft' : 'pill pill-soft';
  return <span className={cls}>{paymentLabel(o)}</span>;
}

/** المجموع والتوصيل والإجمالي كما حُفظت داخل الطلب */
export function OrderMoney({ o }: { o: Order }) {
  const fee = o.deliveryFee;
  const legacy = o.deliveryFee === undefined;
  return (
    <div className="money">
      <div><span>المنتجات</span><span>{formatPrice(o.subtotal)}</span></div>
      {!!o.discount && <div className="discount"><span>الخصم{o.couponCode ? ` (${o.couponCode})` : ''}</span><span>− {formatPrice(o.discount)}</span></div>}
      <div><span>التوصيل{o.delivery.city ? ` (${o.delivery.city})` : ''}</span><span>{legacy ? 'تُؤكَّد معك' : fee === null ? 'تُحدَّد قريباً' : formatPrice(fee ?? 0)}</span></div>
      <div className="total"><span>الإجمالي</span><strong>{o.total != null ? formatPrice(o.total) : `${formatPrice(o.subtotal - (o.discount ?? 0))} + رسوم التوصيل`}</strong></div>
    </div>
  );
}

function MenuLink({ to, icon, label, count, sub }: { to: string; icon: IconName; label: string; count?: number; sub?: string }) {
  return (
    <Link to={to} className="menu-row">
      <Icon name={icon} /> <span className="grow">{label}{sub && <small className="muted">{sub}</small>}</span>
      {!!count && <span className="nav-count">{count}</span>}
      <Icon name="arrow" size={16} />
    </Link>
  );
}

export function Account() {
  const { user, authReady, unread, favorites, attention } = useStore();
  const [editing, setEditing] = useState(false);
  const [orders, setOrders] = useState<Order[] | null>(null);
  useEffect(() => { if (user) return watchMyOrders(user.uid, setOrders, () => setOrders([])); }, [user]);

  if (!authReady) return <div className="page"><div className="skel tall" /></div>;
  if (!user) {
    return (
      <div className="page fade">
        <EmptyState mood="wave" title="حسابك في طلوبي" text="سجّل الدخول لمتابعة طلباتك وإشعاراتك وإدارة عناوين التوصيل."
          action={<div className="stack"><Link to="/login" className="btn btn-brand btn-block">تسجيل الدخول</Link><Link to="/login?mode=up" className="btn btn-outline btn-block">إنشاء حساب جديد</Link></div>} />
        <MenuLink to="/help" icon="help" label="مركز المساعدة" />
      </div>
    );
  }

  const incomplete = profileIncomplete(user);
  const open = orders?.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled').length ?? 0;
  const alertN = attention.newOrders + attention.reviews;
  return (
    <div className="page fade">
      <div className="me">
        <span className="avatar">{(user.name || user.email).trim().charAt(0).toUpperCase()}</span>
        <span><strong>مرحباً، {user.name || ''}</strong><small className="muted">{user.email}{user.city ? ` · ${user.city}` : ''}</small></span>
        {!incomplete && <button className="icon-btn" aria-label="تعديل بياناتي" onClick={() => setEditing((x) => !x)}><Icon name="edit" size={18} /></button>}
      </div>
      {user.banned && <div className="mood-card"><Talloubi mood="sorry" size="xs" /><div><strong>تم إيقاف إرسال الطلبات من حسابك مؤقتاً</strong><p>يُرجى التواصل معنا عبر واتساب للمساعدة.</p></div></div>}

      {incomplete && <ProfileForm user={user} title="أكمل بياناتك: الاسم ورقم الهاتف والمدينة" />}
      {!incomplete && editing && <ProfileForm user={user} title="تعديل بياناتي" onDone={() => setEditing(false)} />}

      {isTeamRole(user.role) && (
        <Link to="/admin" className="admin-link press"><Icon name="shield" /> <span>لوحة الإدارة<small>{{ owner: 'المالك', admin: 'مدير', staff: 'موظف', customer: '' }[user.role]}</small></span>
          {alertN > 0 && <span className="nav-count">{alertN}</span>}<Icon name="arrow" size={18} /></Link>
      )}

      <MenuLink to="/orders?tab=orders" icon="bag" label="طلباتي وتتبّعها" count={open} sub={orders ? ` · ${orders.length} طلب` : ''} />
      <MenuLink to="/notifications" icon="bell" label="الإشعارات" count={unread} />
      <MenuLink to="/account/addresses" icon="pin" label="عناوين التوصيل" sub={user.addresses?.length ? ` · ${user.addresses.length}` : ''} />
      <MenuLink to="/account/reviews" icon="star" label="تقييماتي" />
      <MenuLink to="/favorites" icon="heart" label="المفضّلة" sub={favorites.length ? ` · ${favorites.length}` : ''} />
      <MenuLink to="/account/password" icon="lock" label="تغيير كلمة المرور" />
      <MenuLink to="/help" icon="help" label="مركز المساعدة" />
      <InstallApp />

      <button className="menu-row danger" onClick={() => void signOut()}><Icon name="logout" /> تسجيل الخروج</button>
    </div>
  );
}
