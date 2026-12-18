import { useEffect, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { CityPicker, initialCity, resolveCity } from '../components/CityPicker';
import { EmptyState } from '../components/ProductCard';
import { Stars } from '../components/Stars';
import { Talloubi } from '../components/Talloubi';
import { authErrorMessage, changePassword, saveAddresses } from '../lib/api';
import { myReviews } from '../lib/api-extra';
import { validateAddress } from '../lib/logic';
import { useStore } from '../lib/store';
import type { Address, Review } from '../lib/types';
import { Field } from './Checkout';

function useSignedIn(next: string) {
  const { user, authReady } = useStore();
  if (!authReady) return { wait: <div className="page"><div className="skel tall" /></div>, user: null };
  if (!user) return { wait: <Navigate to={`/login?next=${next}`} replace />, user: null };
  return { wait: null, user };
}

const blank = (): Address => ({ id: '', label: '', name: '', phone: '', cityId: null, city: '', address: '', notes: '' });

/** إدارة عناوين التوصيل: إضافة وتعديل وحذف وتحديد الافتراضي */
export function Addresses() {
  const { wait, user } = useSignedIn('/account/addresses');
  const { cities, showToast } = useStore();
  const [edit, setEdit] = useState<Address | null>(null);
  const [busy, setBusy] = useState(false);
  if (wait || !user) return wait;
  const list = user.addresses ?? [];
  const save = async (next: Address[], def: string, msg: string) => {
    setBusy(true);
    try { await saveAddresses(user, next, def); showToast(msg); setEdit(null); } catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };
  return (
    <div className="page fade">
      {list.length === 0 && !edit && <EmptyState mood="deliver" title="ما فيش عناوين محفوظة" text="احفظ عنوانك مرة وحدة، وفي كل طلب تختاره بلمسة. طلوبي يتفكره عنك." />}
      <div className="stack">
        {list.map((a) => (
          <div key={a.id} className="a-card pad addr-card">
            <div className="addr-head">
              <strong>{a.label || 'عنوان'}</strong>
              {user.defaultAddress === a.id ? <span className="pill pill-ok">الافتراضي</span>
                : <button className="link-btn sm" disabled={busy} onClick={() => void save(list, a.id, 'تمام، صار هذا عنوانك الأساسي ✓')}>اجعله الافتراضي</button>}
            </div>
            <p className="sm">{a.name} · <span dir="ltr">{a.phone}</span></p>
            <p className="muted sm">{a.city} — {a.address}{a.notes ? ` · ${a.notes}` : ''}</p>
            <div className="row-btns">
              <button className="btn btn-outline btn-sm" onClick={() => setEdit(a)}><Icon name="edit" size={16} /> تعديل</button>
              <button className="btn btn-outline btn-sm danger" disabled={busy} onClick={() => {
                if (window.confirm(`نمسحو العنوان «${a.label || a.address}»؟`)) void save(list.filter((x) => x.id !== a.id), user.defaultAddress === a.id ? '' : user.defaultAddress ?? '', 'مسحنا العنوان');
              }}><Icon name="trash" size={16} /> حذف</button>
            </div>
          </div>
        ))}
      </div>
      {edit ? <AddressForm a={edit} cities={cities} busy={busy} onCancel={() => setEdit(null)} onSave={(a) => {
        const next = a.id ? list.map((x) => (x.id === a.id ? a : x)) : [...list, { ...a, id: `a${Date.now().toString(36)}` }];
        void save(next, user.defaultAddress || next[0].id, 'تمام، العنوان محفوظ ✓');
      }} /> : list.length < 10 && (
        <button className="btn btn-brand btn-block" onClick={() => setEdit({ ...blank(), name: user.name, phone: user.phone ?? '', cityId: user.cityId ?? null, city: user.city ?? '' })}>
          <Icon name="plus" size={18} /> إضافة عنوان</button>
      )}
    </div>
  );
}

function AddressForm({ a, cities, busy, onSave, onCancel }: { a: Address; cities: import('../lib/types').City[]; busy: boolean; onSave: (a: Address) => void; onCancel: () => void }) {
  const init = initialCity(cities, a.cityId, a.city);
  const [f, setF] = useState({ ...a, cityPick: init.cityId, other: init.other });
  const [errs, setErrs] = useState<Record<string, string>>({});
  return (
    <form className="form a-card pad" noValidate onSubmit={(e) => {
      e.preventDefault();
      const c = resolveCity(cities, f.cityPick, f.other);
      const out: Address = { id: f.id, label: f.label.trim() || 'عنوان', name: f.name, phone: f.phone, cityId: c.cityId, city: c.city, address: f.address, notes: f.notes };
      const v = validateAddress(out) as Record<string, string>; setErrs(v);
      if (!Object.keys(v).length) onSave(out);
    }}>
      <h3>{a.id ? 'تعديل العنوان' : 'عنوان جديد'}</h3>
      <Field label="اسم العنوان (مثال: المنزل، العمل)"><input value={f.label} maxLength={40} onChange={(e) => setF({ ...f, label: e.target.value })} /></Field>
      <Field label="اسم المستلم" error={errs.name}><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
      <Field label="هاتف المستلم" error={errs.phone}><input type="tel" dir="ltr" inputMode="tel" value={f.phone} onChange={(e) => setF({ ...f, phone: e.target.value })} /></Field>
      <CityPicker cities={cities} cityId={f.cityPick} other={f.other} showFee errCity={errs.city} onChange={(cityPick, other) => setF({ ...f, cityPick, other })} />
      <Field label="العنوان بالتفصيل" error={errs.address}><input placeholder="المنطقة، الشارع، أقرب معلم" value={f.address} onChange={(e) => setF({ ...f, address: e.target.value })} /></Field>
      <Field label="ملاحظات (اختياري)"><input value={f.notes} onChange={(e) => setF({ ...f, notes: e.target.value })} /></Field>
      <div className="row2">
        <button type="button" className="btn btn-outline" onClick={onCancel}>إلغاء</button>
        <button className="btn btn-brand" disabled={busy}>{busy ? 'لحظة، نحفظو…' : 'حفظ العنوان'}</button>
      </div>
    </form>
  );
}

export function PasswordPage() {
  const { wait, user } = useSignedIn('/account/password');
  const { showToast } = useStore();
  const [f, setF] = useState({ current: '', next: '', again: '' });
  const [err, setErr] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  if (wait || !user) return wait;
  return (
    <form className="page fade form" noValidate onSubmit={async (e) => {
      e.preventDefault(); setErr(null);
      if (!f.current) return setErr('اكتب كلمة المرور الحالية الأول');
      if (f.next.length < 6) return setErr('كلمة المرور الجديدة لازم 6 حروف على الأقل');
      if (f.next !== f.again) return setErr('الكلمتين مش نفس الشي، اكتبهم مرة ثانية');
      setBusy(true);
      try { await changePassword(f.current, f.next); showToast('تمام، تغيّرت كلمة المرور ✓'); setF({ current: '', next: '', again: '' }); }
      catch (x) { setErr(authErrorMessage(x)); } finally { setBusy(false); }
    }}>
      <div className="mood-card"><Talloubi mood="secure" size="xs" /><div><h2>تغيير كلمة المرور</h2><p>اختار كلمة قوية وما تشاركهاش مع حد. طلوبي يحمي حسابك.</p></div></div>
      <Field label="كلمة المرور الحالية"><input type="password" autoComplete="current-password" value={f.current} onChange={(e) => setF({ ...f, current: e.target.value })} /></Field>
      <Field label="كلمة المرور الجديدة"><input type="password" autoComplete="new-password" value={f.next} onChange={(e) => setF({ ...f, next: e.target.value })} /></Field>
      <Field label="تأكيد كلمة المرور الجديدة"><input type="password" autoComplete="new-password" value={f.again} onChange={(e) => setF({ ...f, again: e.target.value })} /></Field>
      {err && <p className="alert" role="alert">{err}</p>}
      <button className="btn btn-brand btn-block" disabled={busy}>{busy ? 'لحظة…' : 'حفظ كلمة المرور'}</button>
    </form>
  );
}

export function MyReviewsPage() {
  const { wait, user } = useSignedIn('/account/reviews');
  const { products } = useStore();
  const [list, setList] = useState<Review[] | null>(null);
  useEffect(() => { if (user) void myReviews(user.uid).then(setList).catch(() => setList([])); }, [user]);
  if (wait || !user) return wait;
  return (
    <div className="page fade">
      {list === null ? <div className="skel tall" /> : !list.length ? (
        <EmptyState mood="love" title="ما قيّمتش حتى منتج بعد" text="أول ما يوصلك طلبك، قيّم كل منتج من صفحة الطلب. رأيك يفرق معانا!" action={<Link to="/orders?tab=orders" className="btn btn-brand">طلباتي</Link>} />
      ) : (
        <div className="stack">
          {list.map((r) => (
            <Link key={r.id} to={`/orders/${r.orderId}`} className="a-card pad review-item press">
              <strong>{products.find((p) => p.id === r.productId)?.name ?? 'منتج'}</strong>
              <Stars value={r.rating} size={16} />
              {r.text && <p className="sm">{r.text}</p>}
              <small className="muted">{new Date(r.createdAt).toLocaleDateString('ar-LY')}</small>
            </Link>
          ))}
        </div>
      )}
    </div>
  );
}
