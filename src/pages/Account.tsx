import { useEffect, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { EmptyState } from '../components/ProductCard';
import { authErrorMessage, myOrders, resetPassword, signIn, signOut, signUp } from '../lib/api';
import { formatPrice, hasRole, STATUS_LABEL, STATUS_STEPS, statusStep } from '../lib/logic';
import { useStore } from '../lib/store';
import type { Order } from '../lib/types';
import { Field } from './Checkout';
import { WHATSAPP } from '../lib/firebase';

export function Login() {
  const { user, showToast } = useStore();
  const [params] = useSearchParams();
  const nav = useNavigate();
  const [mode, setMode] = useState<'in' | 'up'>(params.get('mode') === 'up' ? 'up' : 'in');
  const [f, setF] = useState({ name: '', email: '', password: '', phone: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const next = params.get('next') || '/account';

  if (user) return <Navigate to={next} replace />;
  const set = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });

  const submit = async (e: React.FormEvent) => {
    e.preventDefault(); setErr(null);
    if (mode === 'up' && f.name.trim().length < 2) return setErr('اكتب اسمك');
    setBusy(true);
    try {
      if (mode === 'in') await signIn(f.email, f.password);
      else await signUp(f.name.trim(), f.email, f.password, f.phone);
      nav(next, { replace: true });
    } catch (x) { setErr(authErrorMessage(x)); } finally { setBusy(false); }
  };

  return (
    <form className="page fade form" onSubmit={submit}>
      <div className="auth-card">
        <img src="./brand/mascot.webp" alt="" className="auth-mascot" />
        <h1>{mode === 'in' ? 'أهلاً من جديد' : 'حساب جديد في طلوبي'}</h1>
        <p className="muted">{mode === 'in' ? 'سجّل دخولك لتتابع طلباتك.' : 'تابع طلباتك واحفظ بياناتك للمرة الجاية.'}</p>
        <div className="seg" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'in'} className={mode === 'in' ? 'on' : ''} onClick={() => setMode('in')}>تسجيل الدخول</button>
          <button type="button" role="tab" aria-selected={mode === 'up'} className={mode === 'up' ? 'on' : ''} onClick={() => setMode('up')}>إنشاء حساب</button>
        </div>
        {mode === 'up' && <Field label="الاسم"><input autoComplete="name" value={f.name} onChange={set('name')} /></Field>}
        <Field label="البريد الإلكتروني"><input type="email" dir="ltr" autoComplete="email" required value={f.email} onChange={set('email')} /></Field>
        <Field label="كلمة المرور"><input type="password" autoComplete={mode === 'in' ? 'current-password' : 'new-password'} minLength={6} required value={f.password} onChange={set('password')} /></Field>
        {mode === 'up' && <Field label="رقم الهاتف (اختياري)"><input type="tel" dir="ltr" inputMode="tel" value={f.phone} onChange={set('phone')} /></Field>}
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

export function OrderTrack({ o }: { o: Order }) {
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
      <div className="order-foot">
        <span className="muted sm">{new Date(o.createdAt).toLocaleDateString('ar-LY')} · {o.lines.reduce((s, l) => s + l.qty, 0)} قطعة{o.hasPreorder ? ' · يتضمن حجزاً مسبقاً' : ''}</span>
        <strong>{formatPrice(o.subtotal)}</strong>
      </div>
    </div>
  );
}

export function OrderDone() {
  const { id } = useParams();
  const { state } = useLocation() as { state?: { order?: Order } };
  const o = state?.order;
  return (
    <div className="page fade done">
      <img src="./brand/mascot.webp" alt="طلوبي يحتفل بطلبك" className="done-mascot bob" />
      <h1>تم استلام طلبك!</h1>
      <p className="muted">{o ? <>رقم الطلب <strong dir="ltr">#{o.number}</strong> · </> : null}بنتواصل معك لتأكيد الطلب وسعر التوصيل.</p>
      {o && <OrderTrack o={o} />}
      <div className="stack">
        <Link to="/account" className="btn btn-brand btn-block">تتبّع طلباتي</Link>
        <a className="btn btn-outline btn-block" target="_blank" rel="noreferrer"
          href={`https://wa.me/${WHATSAPP}?text=${encodeURIComponent(`مرحباً طلوبي، طلبي رقم ${o?.number ?? id}`)}`}>تواصل معنا عبر واتساب</a>
      </div>
    </div>
  );
}

export function Account() {
  const { user, authReady } = useStore();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    myOrders(user.uid).then(setOrders).catch((e) => { setErr(authErrorMessage(e)); setOrders([]); });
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

  const pre = orders?.filter((o) => o.hasPreorder) ?? [];
  return (
    <div className="page fade">
      <div className="me">
        <span className="avatar">{(user.name || user.email).trim().charAt(0).toUpperCase()}</span>
        <span><strong>أهلاً {user.name || ''}</strong><small className="muted">{user.email}</small></span>
      </div>

      {hasRole(user.role, 'staff') && (
        <Link to="/admin" className="admin-link press"><Icon name="shield" /> <span>لوحة الإدارة<small>{{ owner: 'المالك', admin: 'مدير', staff: 'موظف', customer: '' }[user.role]}</small></span><Icon name="arrow" size={18} /></Link>
      )}

      <h2 className="h2">طلباتي</h2>
      {err && <p className="alert">{err}</p>}
      {orders === null ? <div className="skel" /> : orders.length ? (
        <div className="stack">{orders.map((o) => <OrderTrack key={o.id} o={o} />)}</div>
      ) : <p className="muted">لا توجد طلبات بعد. <Link to="/shop">ابدأ التسوق</Link></p>}

      {pre.length > 0 && (<><h2 className="h2">طلباتي المسبقة</h2><div className="stack">{pre.map((o) => <OrderTrack key={o.id} o={o} />)}</div></>)}

      <button className="menu-row danger" onClick={() => void signOut()}><Icon name="logout" /> تسجيل الخروج</button>
    </div>
  );
}
