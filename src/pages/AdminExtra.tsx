import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { authErrorMessage, deleteCoupon, listCoupons, listStockAlerts, removeStockAlert, saveCoupon } from '../lib/api';
import { formatPrice, normalizeCode, PAYMENT_LABEL, salesStats, whatsappLink } from '../lib/logic';
import { useStore } from '../lib/store';
import type { Coupon, StockAlert } from '../lib/types';
import { Field } from './Checkout';

/* ------------------------------------------------------------------ */
/* لوحة المبيعات                                                        */
/* ------------------------------------------------------------------ */
function Tile({ label, value, sub }: { label: string; value: string; sub?: string }) {
  return <div className="tile"><small>{label}</small><strong>{value}</strong>{sub && <span>{sub}</span>}</div>;
}

/** قائمة مرتبة بأشرطة أفقية بلون واحد؛ القيم مكتوبة نصاً بجانب كل شريط */
function Bars({ rows }: { rows: { label: string; value: number; text: string }[] }) {
  const max = Math.max(1, ...rows.map((r) => r.value));
  if (!rows.length) return <p className="muted sm">لا توجد بيانات بعد.</p>;
  return (
    <ul className="bars">
      {rows.map((r) => (
        <li key={r.label}>
          <span className="bar-label">{r.label}</span>
          <span className="bar-track"><span className="bar-fill" style={{ width: `${Math.max(3, (r.value / max) * 100)}%` }} /></span>
          <span className="bar-val">{r.text}</span>
        </li>
      ))}
    </ul>
  );
}

export function SalesAdmin() {
  const { liveOrders, products } = useStore();
  const st = useMemo(() => salesStats(liveOrders ?? [], products), [liveOrders, products]);
  if (!liveOrders) return <div className="skel tall" />;
  return (
    <div className="stack">
      <p className="muted sm">المبيعات = قيمة المنتجات بعد الخصم (بدون التوصيل)، للطلبات غير الملغاة.</p>
      <div className="tiles">
        <Tile label="اليوم" value={formatPrice(st.today.sales)} sub={`${st.today.orders} طلب`} />
        <Tile label="آخر 7 أيام" value={formatPrice(st.week.sales)} sub={`${st.week.orders} طلب`} />
        <Tile label="هذا الشهر" value={formatPrice(st.month.sales)} sub={`${st.month.orders} طلب`} />
        <Tile label="متوسط الطلب" value={formatPrice(st.avgOrder)} sub={`${st.cancelled} ملغي`} />
      </div>
      {(st.pendingReview > 0 || st.pendingFee > 0) && (
        <p className="note sm">بانتظارك: {st.pendingReview > 0 && `${st.pendingReview} حوالة للمراجعة`}{st.pendingReview > 0 && st.pendingFee > 0 && ' · '}{st.pendingFee > 0 && `${st.pendingFee} طلب بدون سعر توصيل`}</p>
      )}
      <div className="a-card pad"><h3>الأكثر مبيعاً (بالقطع)</h3>
        <Bars rows={st.topProducts.map((p) => ({ label: p.name, value: p.qty, text: `${p.qty} قطعة` }))} /></div>
      <div className="a-card pad"><h3>الطلبات حسب المدينة</h3>
        <Bars rows={st.byCity.map((c) => ({ label: c.city, value: c.orders, text: `${c.orders} طلب` }))} /></div>
      <div className="a-card pad"><h3>طرق الدفع</h3>
        <Bars rows={st.byPayment.map((p) => ({ label: PAYMENT_LABEL[p.method] ?? p.method, value: p.orders, text: `${p.orders} طلب` }))} /></div>
      <div className="a-card pad">
        <h3>مخزون منخفض (قطعتان أو أقل)</h3>
        {st.lowStock.length ? (
          <ul className="low-stock">{st.lowStock.map((x) => (
            <li key={x.productId + x.variant}><Link to={`/product/${x.productId}`}>{x.name} · {x.variant}</Link>
              <span className={x.stock === 0 ? 'pill pill-dark' : 'pill pill-brand-soft'}>{x.stock === 0 ? 'نفد' : `${x.stock} متبقي`}</span></li>
          ))}</ul>
        ) : <p className="muted sm">كل المنتجات متوفرة بكميات جيدة.</p>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* أكواد الخصم                                                          */
/* ------------------------------------------------------------------ */
const blankCoupon = (): Coupon => ({ code: '', type: 'percent', value: 10, active: true, minSubtotal: 0, startAt: null, endAt: null, maxUses: 0, uses: 0, lastOrder: null });
const toDate = (ms: number | null) => (ms == null ? '' : new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 10));
const fromDate = (v: string, end: boolean) => (v ? new Date(`${v}T${end ? '23:59:59' : '00:00:00'}`).getTime() : null);

export function CouponsAdmin() {
  const { showToast } = useStore();
  const [list, setList] = useState<Coupon[] | null>(null);
  const [f, setF] = useState<Coupon>(blankCoupon());
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const load = useCallback(() => listCoupons().then(setList).catch((e) => { showToast(authErrorMessage(e)); setList([]); }), [showToast]);
  useEffect(() => { void load(); }, [load]);

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const code = normalizeCode(f.code);
    if (!code) return showToast('أدخل الرمز بأحرف إنجليزية أو أرقام');
    if (!editing && list?.some((c) => c.code === code)) return showToast('هذا الرمز مستخدم مسبقاً');
    if (!(f.value > 0) || (f.type === 'percent' && f.value > 100)) return showToast(f.type === 'percent' ? 'يجب أن تكون النسبة بين 1 و100' : 'أدخل مبلغ الخصم');
    if (f.startAt != null && f.endAt != null && f.endAt < f.startAt) return showToast('يجب أن يكون تاريخ النهاية بعد تاريخ البداية');
    setBusy(true);
    try {
      await saveCoupon({ ...f, code, maxUses: Math.max(0, Math.floor(f.maxUses)), minSubtotal: Math.max(0, f.minSubtotal) });
      showToast('تم حفظ الكود'); setF(blankCoupon()); setEditing(false); await load();
    } catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };

  const describe = (c: Coupon) => [
    c.type === 'percent' ? `${c.value}%` : formatPrice(c.value),
    c.minSubtotal ? `من ${formatPrice(c.minSubtotal)}` : '',
    `استُخدم ${c.uses}${c.maxUses ? ` من ${c.maxUses}` : ''}`,
    c.endAt ? `حتى ${new Date(c.endAt).toLocaleDateString('ar-LY')}` : '',
  ].filter(Boolean).join(' · ');

  return (
    <div className="stack">
      <p className="note sm">العميل يكتب الكود عند إتمام الطلب، ويُحسب الخصم من قيمة المنتجات. قواعد الأمان تتحقق من الكود وقيمة الخصم وعدد الاستخدامات.</p>
      {list === null ? <div className="skel" /> : list.length === 0 ? <p className="muted">لا توجد أكواد بعد.</p> : list.map((c) => (
        <div key={c.code} className={c.active ? 'a-card city-row' : 'a-card city-row off'}>
          <span className="city-main"><strong dir="ltr">{c.code}</strong><small>{describe(c)}{c.active ? '' : ' · معطّل'}</small></span>
          <label className="mini-switch"><input type="checkbox" checked={c.active} aria-label={`تفعيل ${c.code}`} onChange={async () => {
            try { await saveCoupon({ ...c, active: !c.active }); await load(); } catch (x) { showToast(authErrorMessage(x)); }
          }} /></label>
          <button className="icon-btn" aria-label={`تعديل ${c.code}`} onClick={() => { setF(c); setEditing(true); }}><Icon name="edit" size={18} /></button>
          <button className="icon-btn" aria-label={`حذف ${c.code}`} onClick={async () => {
            if (!window.confirm(`حذف الكود ${c.code}؟ الطلبات السابقة تحتفظ بخصمها.`)) return;
            try { await deleteCoupon(c.code); await load(); showToast('حُذف الكود'); } catch (x) { showToast(authErrorMessage(x)); }
          }}><Icon name="trash" size={18} /></button>
        </div>
      ))}
      <form className="form a-card pad" onSubmit={save} noValidate>
        <h3>{editing ? `تعديل ${f.code}` : 'كود جديد'}</h3>
        <Field label="الكود (إنجليزي وأرقام)"><input dir="ltr" disabled={editing} value={f.code} onChange={(e) => setF({ ...f, code: e.target.value.toUpperCase() })} placeholder="TALLOUBI10" /></Field>
        <div className="row2">
          <Field label="نوع الخصم"><select value={f.type} onChange={(e) => setF({ ...f, type: e.target.value as Coupon['type'] })}><option value="percent">نسبة مئوية</option><option value="fixed">مبلغ ثابت (د.ل)</option></select></Field>
          <Field label={f.type === 'percent' ? 'النسبة %' : 'المبلغ (د.ل)'}><input type="number" inputMode="decimal" min={0} value={f.value || ''} onChange={(e) => setF({ ...f, value: Number(e.target.value) })} /></Field>
        </div>
        <div className="row2">
          <Field label="أقل قيمة للطلب (اختياري)"><input type="number" inputMode="decimal" min={0} value={f.minSubtotal || ''} onChange={(e) => setF({ ...f, minSubtotal: Number(e.target.value) || 0 })} /></Field>
          <Field label="أقصى استخدام (0 = مفتوح)"><input type="number" inputMode="numeric" min={0} value={f.maxUses} onChange={(e) => setF({ ...f, maxUses: Number(e.target.value) || 0 })} /></Field>
        </div>
        <div className="row2">
          <Field label="يبدأ (اختياري)"><input type="date" value={toDate(f.startAt)} onChange={(e) => setF({ ...f, startAt: fromDate(e.target.value, false) })} /></Field>
          <Field label="ينتهي (اختياري)"><input type="date" value={toDate(f.endAt)} onChange={(e) => setF({ ...f, endAt: fromDate(e.target.value, true) })} /></Field>
        </div>
        <label className="switch-row"><span>مفعّل</span><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /></label>
        <div className="row2">
          {editing ? <button type="button" className="btn btn-outline" onClick={() => { setF(blankCoupon()); setEditing(false); }}>إلغاء</button> : <span />}
          <button className="btn btn-brand" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ الكود'}</button>
        </div>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* طلبات «نبّهني لما يتوفر»                                              */
/* ------------------------------------------------------------------ */
export function AlertsAdmin() {
  const { showToast, products } = useStore();
  const [list, setList] = useState<StockAlert[] | null>(null);
  const load = useCallback(() => listStockAlerts().then(setList).catch((e) => { showToast(authErrorMessage(e)); setList([]); }), [showToast]);
  useEffect(() => { void load(); }, [load]);
  if (list === null) return <div className="skel" />;
  if (!list.length) return <p className="muted">لا توجد طلبات توفر حالياً. يظهر هنا العملاء الذين طلبوا تنبيهاً عند توفر لون نفد.</p>;

  // تجميع حسب المنتج واللون
  const groups = new Map<string, StockAlert[]>();
  for (const a of list) groups.set(`${a.productId}__${a.variantId}`, [...(groups.get(`${a.productId}__${a.variantId}`) ?? []), a]);
  return (
    <div className="stack">
      <p className="note sm">عند توفر اللون من جديد، راسل كل عميل عبر واتساب ثم احذف طلبه من القائمة.</p>
      {[...groups.entries()].map(([k, items]) => {
        const p = products.find((x) => x.id === items[0].productId);
        const stock = p?.variants.find((v) => v.id === items[0].variantId)?.stock ?? 0;
        return (
          <div key={k} className="a-card pad stack sm-gap">
            <div className="order-pay"><strong>{items[0].productName} · {items[0].variantName}</strong>
              <span className={stock > 0 ? 'pill pill-ok' : 'pill pill-dark'}>{stock > 0 ? `متوفر الآن (${stock})` : 'ما زال نافداً'}</span></div>
            <small className="muted">{items.length} {items.length === 1 ? 'عميل ينتظر' : 'عملاء ينتظرون'}</small>
            {items.map((a) => (
              <div key={a.id} className="alert-row">
                <span><strong>{a.name || '—'}</strong><small dir="ltr">{a.phone}</small></span>
                {a.phone && <a className="icon-btn" target="_blank" rel="noreferrer" aria-label={`مراسلة ${a.name} عبر واتساب`}
                  href={whatsappLink(a.phone, `مرحباً ${a.name}، ${a.productName} باللون ${a.variantName} صار متوفراً في طلوبي ✨`)}><Icon name="whatsapp" size={18} /></a>}
                <button className="icon-btn" aria-label={`حذف طلب ${a.name}`} onClick={async () => {
                  try { await removeStockAlert(a.id); await load(); } catch (x) { showToast(authErrorMessage(x)); }
                }}><Icon name="trash" size={18} /></button>
              </div>
            ))}
          </div>
        );
      })}
    </div>
  );
}
