import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, Navigate, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import {
  authErrorMessage, cancelAndRestock, deleteOrder, deleteProductImage, getProof, listProducts, resolveImage, uploadProductImage, reviewPayment, saveCategory, saveProduct, setOrderFee, setOrderStatus, setStock,
} from '../lib/api';
import { deleteProduct } from '../lib/api-extra';
import {
  can, filterOrders, formatPrice, isTeamRole, isValidFee, orderPriceIssues, orderStage, PAYMENT_LABEL, paymentStatusOf, STAGE_LABEL, stageCounts, STAGES, STATUS_LABEL, whatsappLink,
  type OrderFilter,
} from '../lib/logic';
import { useStore } from '../lib/store';
import type { Category, Order, OrderStatus, Perm, Product, ProductSpec } from '../lib/types';
import { Field } from './Checkout';
import { Img } from '../components/Img';
import { OrderMoney } from './Account';
import { PayPill, Timeline } from './Orders';
import { AdsAdmin, DeliveryAdmin, PaymentsAdmin, StoreInfoAdmin } from './AdminSettings';
import { AlertsAdmin, CouponsAdmin } from './AdminExtra';
import { CustomersAdmin, TeamAdmin } from './AdminPeople';
import { BackupAdmin, ContentAdmin, ReportsAdmin } from './AdminContent';
import { compressImage, ImageError } from '../lib/image';
import { useConfirm } from '../components/ConfirmDialog';

type Tab = 'orders' | 'reports' | 'products' | 'alerts' | 'categories' | 'customers' | 'content' | 'coupons' | 'ads' | 'delivery' | 'payments' | 'store' | 'team' | 'backup';
/** الحالات التي تُختار من القائمة (الإلغاء له زر خاص لأنه يعيد المخزون ويتطلب سبباً) */
const SETTABLE: OrderStatus[] = ['new', 'confirmed', 'preparing', 'ready', 'shipping', 'delivered'];
const LOW_AT = 2;

export function Admin() {
  const { user, authReady, attention } = useStore();
  const [params, setParams] = useSearchParams();
  if (!authReady) return <div className="page"><div className="skel tall" /></div>;
  if (!user || !isTeamRole(user.role)) return <Navigate to="/account" replace />;
  const c = (p: Perm) => can(user, p);
  const owner = user.role === 'owner';
  const tabs: { k: Tab; label: string; show: boolean; n?: number }[] = [
    { k: 'orders', label: 'الطلبات', show: c('orders') || c('payments'), n: attention.newOrders + (c('payments') ? attention.reviews : 0) },
    { k: 'reports', label: 'التقارير', show: c('reports') },
    { k: 'products', label: c('products') ? 'المنتجات والمخزون' : 'المخزون', show: c('products') || c('stock'), n: attention.lowStock },
    { k: 'alerts', label: 'طلبات التوفر', show: c('stock') || c('products') },
    { k: 'categories', label: 'التصنيفات', show: c('products') },
    { k: 'customers', label: 'العملاء', show: c('customers') },
    { k: 'content', label: 'المحتوى والإشعارات', show: c('marketing') },
    { k: 'ads', label: 'البنرات والإعلانات', show: c('marketing') },
    { k: 'coupons', label: 'أكواد الخصم', show: c('marketing') },
    { k: 'delivery', label: 'التوصيل', show: c('settings') },
    { k: 'payments', label: 'طرق الدفع', show: c('settings') },
    { k: 'store', label: 'التواصل والصفحات', show: c('settings') },
    { k: 'team', label: 'الفريق والصلاحيات', show: owner },
    { k: 'backup', label: 'النسخ الاحتياطي', show: owner },
  ];
  const visible = tabs.filter((t) => t.show);
  const want = params.get('tab') as Tab | null;
  const tab: Tab = visible.find((t) => t.k === want)?.k ?? visible[0]?.k ?? 'orders';
  const pick = (k: Tab) => setParams({ tab: k }, { replace: true });
  if (!visible.length) return <div className="page"><p className="alert">لا توجد صلاحيات مفعّلة لحسابك بعد. تواصل مع مالك المتجر.</p></div>;
  return (
    <div className="page fade admin">
      <div className="chips admin-tabs" role="tablist">
        {visible.map((t) => (
          <button key={t.k} role="tab" aria-selected={tab === t.k} className={tab === t.k ? 'chip on' : 'chip'} onClick={() => pick(t.k)}>
            {t.label}{!!t.n && <span className="nav-count">{t.n}</span>}
          </button>
        ))}
      </div>
      {tab === 'orders' && <Orders />}
      {tab === 'reports' && <ReportsAdmin />}
      {tab === 'products' && <Products canEdit={c('products')} />}
      {tab === 'alerts' && <AlertsAdmin />}
      {tab === 'categories' && <Categories />}
      {tab === 'customers' && <CustomersAdmin />}
      {tab === 'content' && <ContentAdmin />}
      {tab === 'ads' && <AdsAdmin />}
      {tab === 'coupons' && <CouponsAdmin />}
      {tab === 'delivery' && <DeliveryAdmin />}
      {tab === 'payments' && <PaymentsAdmin isOwner={owner} />}
      {tab === 'store' && <StoreInfoAdmin />}
      {tab === 'team' && owner && <TeamAdmin />}
      {tab === 'backup' && owner && <BackupAdmin />}
    </div>
  );
}

const dayStart = (s: string) => (s ? new Date(`${s}T00:00:00`).getTime() : null);
const dayEnd = (s: string) => (s ? new Date(`${s}T23:59:59.999`).getTime() : null);
const dt = (n: number) => new Date(n).toLocaleString('ar-LY', { dateStyle: 'medium', timeStyle: 'short' });

function Orders() {
  const { showToast, liveOrders, reloadCatalog, user, actor, cities } = useStore();
  const [patches, setPatches] = useState<Record<string, Partial<Order>>>({});
  const [stage, setStage] = useState<OrderFilter['stage']>('open');
  const [q, setQ] = useState('');
  const [payment, setPayment] = useState<OrderFilter['payment']>('all');
  const [city, setCity] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [sort, setSort] = useState<'new' | 'old'>('new');
  const [showFilters, setShowFilters] = useState(false);
  const [open, setOpen] = useState<string | null>(null);
  const restocking = useRef(new Set<string>());
  // الطلبات تصل مباشرة؛ التعديلات المحلية تُعرض فوراً حتى يصل التحديث
  useEffect(() => { setPatches({}); }, [liveOrders]);
  const list = useMemo(() => liveOrders?.map((o) => (patches[o.id] ? { ...o, ...patches[o.id] } : o)) ?? null, [liveOrders, patches]);
  const patch = (id: string, p: Partial<Order>) => setPatches((x) => ({ ...x, [id]: { ...x[id], ...p } }));

  // طلبات قديمة ألغاها العملاء قبل هذا التحديث ولم يُعد مخزونها: نعيده تلقائياً
  useEffect(() => {
    if (!can(user, 'orders')) return;
    for (const o of liveOrders ?? []) {
      if (o.status !== 'cancelled' || o.restocked !== false || restocking.current.has(o.id)) continue;
      restocking.current.add(o.id);
      cancelAndRestock(o, '', actor).then(() => { showToast(`أعدنا مخزون الطلب الملغي #${o.number}`); void reloadCatalog(); })
        .catch(() => restocking.current.delete(o.id));
    }
  }, [liveOrders, showToast, reloadCatalog, user, actor]);

  // تغيير البحث أو الفلاتر يغلق الطلب المفتوح حتى تطابق النتائج ما بُحث عنه
  useEffect(() => { setOpen(null); }, [q, payment, city, from, to, sort]);
  const counts = useMemo(() => stageCounts(list ?? []), [list]);
  const filter: OrderFilter = { q, stage, payment, city, from: dayStart(from), to: dayEnd(to), sort };
  const shown = useMemo(() => {
    const r = filterOrders(list ?? [], filter);
    // الطلب المفتوح يبقى ظاهراً بعد تغيير حالته (مثلاً إلى «تم الاستلام») حتى يُغلق
    const cur = open ? list?.find((o) => o.id === open) : undefined;
    return cur && !r.includes(cur) ? [cur, ...r] : r;
  },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [list, q, stage, payment, city, from, to, sort, open]);
  const openN = (list ?? []).length - counts.delivered - counts.cancelled;
  const orderCities = useMemo(() => [...new Set([...(cities ?? []).map((c) => c.name), ...(list ?? []).map((o) => o.delivery.city)])].filter(Boolean).sort(), [cities, list]);
  const nFilters = [payment !== 'all', !!city, !!from, !!to, sort !== 'new'].filter(Boolean).length;

  return (
    <>
      <div className="search"><Icon name="search" size={18} />
        <input type="search" aria-label="بحث في الطلبات" placeholder="رقم الطلب، الكود، الاسم أو الهاتف" value={q} onChange={(e) => setQ(e.target.value)} />
        <button className={nFilters ? 'icon-btn sm on' : 'icon-btn sm'} aria-label="الفلاتر" aria-expanded={showFilters} onClick={() => setShowFilters((x) => !x)}>
          <Icon name="filter" size={18} />{nFilters > 0 && <span className="dot-count">{nFilters}</span>}
        </button>
      </div>
      {showFilters && (
        <div className="a-card pad filters">
          <div className="row2">
            <Field label="طريقة الدفع"><select value={payment} onChange={(e) => setPayment(e.target.value as OrderFilter['payment'])}>
              <option value="all">الكل</option><option value="cod">{PAYMENT_LABEL.cod}</option><option value="bank">{PAYMENT_LABEL.bank}</option></select></Field>
            <Field label="المدينة"><select value={city} onChange={(e) => setCity(e.target.value)}>
              <option value="">كل المدن</option>{orderCities.map((c) => <option key={c} value={c}>{c}</option>)}</select></Field>
          </div>
          <div className="row2">
            <Field label="من تاريخ"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
            <Field label="إلى تاريخ"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
          </div>
          <div className="row-between">
            <div className="seg sm" role="group" aria-label="الترتيب">
              <button className={sort === 'new' ? 'on' : ''} aria-pressed={sort === 'new'} onClick={() => setSort('new')}>الأحدث أولاً</button>
              <button className={sort === 'old' ? 'on' : ''} aria-pressed={sort === 'old'} onClick={() => setSort('old')}>الأقدم أولاً</button>
            </div>
            {nFilters > 0 && <button className="btn-link" onClick={() => { setPayment('all'); setCity(''); setFrom(''); setTo(''); setSort('new'); }}>مسح الفلاتر</button>}
          </div>
        </div>
      )}
      <div className="chips stage-chips" role="group" aria-label="مرحلة الطلب">
        <button className={stage === 'open' ? 'chip on' : 'chip'} onClick={() => { setStage('open'); setOpen(null); }}>المفتوحة <b>{openN}</b></button>
        {STAGES.map((s) => (
          <button key={s} className={stage === s ? 'chip on' : 'chip'} onClick={() => { setStage(s); setOpen(null); }} disabled={!counts[s] && stage !== s}>
            {STAGE_LABEL[s]} <b>{counts[s]}</b>
          </button>
        ))}
        <button className={stage === 'all' ? 'chip on' : 'chip'} onClick={() => { setStage('all'); setOpen(null); }}>الكل <b>{list?.length ?? 0}</b></button>
      </div>
      {list === null ? <div className="skel" /> : !shown.length ? <p className="muted center">لا توجد طلبات مطابقة.</p> : (
        <div className="stack">
          <p className="muted sm">{shown.length} طلب</p>
          {shown.map((o) => (
            <div key={o.id} className={`a-card stage-${orderStage(o)}`}>
              <button className="a-card-head" onClick={() => setOpen(open === o.id ? null : o.id)} aria-expanded={open === o.id}>
                <span><strong dir="ltr">#{o.number}</strong><small>{o.delivery.name} · {o.delivery.city} · {new Date(o.createdAt).toLocaleDateString('ar-LY', { day: 'numeric', month: 'short' })}</small></span>
                <span className="end"><strong>{formatPrice(o.total ?? o.subtotal)}{o.total == null ? ' +' : ''}</strong><small className={`pill stage-pill st-${orderStage(o)}`}>{STAGE_LABEL[orderStage(o)]}</small></span>
              </button>
              {open === o.id && <AdminOrder o={o} onPatch={(p) => patch(o.id, p)} />}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function AdminOrder({ o, onPatch }: { o: Order; onPatch: (p: Partial<Order>) => void }) {
  const { showToast, products, reloadCatalog, user, actor } = useStore();
  const [proof, setProof] = useState<string | null | undefined>(undefined);
  const [fee, setFee] = useState(o.deliveryFee != null ? String(o.deliveryFee) : '');
  const [busy, setBusy] = useState(false);
  const [dialog, ask] = useConfirm();
  const issues = orderPriceIssues(o, products);
  const ps = paymentStatusOf(o);
  const canOrders = can(user, 'orders');
  const canPay = can(user, 'payments');
  const canDelete = user?.role === 'owner' || (user?.role === 'admin' && canOrders);
  const run = async (fn: () => Promise<unknown>, ok: string) => {
    if (busy) return;
    setBusy(true);
    try { await fn(); showToast(ok); } catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };
  const phones = [o.delivery.phone, o.phone2].filter(Boolean) as string[];

  const changeStatus = async (st: OrderStatus) => {
    if (st === o.status) return;
    const impact = [`الحالة: «${STATUS_LABEL[o.status]}» ← «${STATUS_LABEL[st]}»`, 'يُسجَّل التغيير في السجل الزمني باسمك', 'يصل إشعار للعميل'];
    if (o.payment === 'bank' && ps !== 'paid' && st !== 'new') impact.unshift('⚠️ الحوالة لم تُؤكَّد بعد — الطلب غير مدفوع');
    if (o.deliveryFee === null && (st === 'shipping' || st === 'delivered')) impact.unshift('⚠️ لم يُحدَّد سعر التوصيل لهذا الطلب');
    if ((await ask({ title: `تغيير حالة الطلب #${o.number}`, impact, confirmText: 'تغيير الحالة' })) === false) return;
    void run(async () => onPatch(await setOrderStatus(o, st, actor)), 'تم تحديث الحالة وإشعار العميل');
  };
  const cancel = async () => {
    const reason = await ask({
      title: `إلغاء الطلب #${o.number}`, danger: true, confirmText: 'إلغاء الطلب',
      impact: ['تتغير الحالة إلى «ملغي» نهائياً', 'تُعاد كل الكميات إلى المخزون', 'يصل للعميل إشعار بالسبب', 'لا يمكن التراجع'],
      input: { label: 'سبب الإلغاء (يراه العميل)', min: 2, placeholder: 'مثال: طلب العميل الإلغاء عبر واتساب' },
    });
    if (reason === false) return;
    void run(async () => { onPatch(await cancelAndRestock(o, reason, actor)); void reloadCatalog(); }, 'أُلغي الطلب وأُعيد المخزون');
  };
  const remove = async () => {
    const r = await ask({
      title: `حذف الطلب #${o.number} نهائياً`, danger: true, confirmText: 'حذف نهائي', typeToConfirm: o.number,
      impact: ['يُحذف الطلب وسجلّه الزمني وصورة الإثبات من قاعدة البيانات', ...(o.status !== 'cancelled' || o.restocked === false ? ['تُعاد كمياته إلى المخزون'] : []),
        'يختفي من «طلباتي» عند العميل ومن التقارير', 'يُسجَّل الحذف في سجل النشاط', 'يُفضَّل «الإلغاء» بدلاً من الحذف للاحتفاظ بالسجل'],
    });
    if (r === false) return;
    void run(async () => { await deleteOrder(o, actor); void reloadCatalog(); }, 'حُذف الطلب');
  };
  const confirmPaid = async () => {
    const r = await ask({ title: 'تأكيد وصول الحوالة', confirmText: 'نعم، وصلت الحوالة', impact: [
      `المبلغ: ${o.total != null ? formatPrice(o.total) : 'غير مكتمل (التوصيل لم يُحدد)'}`, 'تأكد من وصول المبلغ فعلياً إلى الحساب قبل التأكيد',
      'تصبح حالة الدفع «مدفوع» ويُسجَّل اسمك ووقت التأكيد', o.status === 'new' ? 'يتحول الطلب إلى «تم التأكيد» ويُشعَر العميل' : 'يُشعَر العميل'] });
    if (r === false) return;
    void run(async () => onPatch(await reviewPayment(o, 'paid', '', actor)), 'تم تأكيد وصول الحوالة');
  };
  const reject = async () => {
    const note = await ask({ title: 'رفض إثبات التحويل', danger: true, confirmText: 'رفض الإثبات',
      impact: ['يُطلب من العميل إرسال إثبات جديد', 'يرى العميل السبب في صفحة طلبه ويصله إشعار'],
      input: { label: 'سبب الرفض (يراه العميل)', min: 2, placeholder: 'مثال: الصورة غير واضحة / المبلغ غير مطابق' } });
    if (note === false) return;
    void run(async () => onPatch(await reviewPayment(o, 'rejected', note, actor)), 'تم رفض الإثبات');
  };
  const codPaid = async () => {
    if ((await ask({ title: 'تسجيل استلام المبلغ نقداً', impact: [`المبلغ: ${formatPrice(o.total ?? o.subtotal)}`, 'يُسجَّل اسمك ووقت الاستلام'], confirmText: 'تسجيل' })) === false) return;
    void run(async () => onPatch(await reviewPayment(o, 'paid', '', actor)), 'تم تسجيل الدفع');
  };

  return (
    <div className="a-card-body">
      {dialog}
      <div className="row-btns">
        {phones.map((ph) => <a key={ph} href={`tel:${ph}`} className="btn btn-outline btn-sm" dir="ltr"><Icon name="chat" size={14} /> {ph}</a>)}
        <a href={whatsappLink(o.delivery.phone, `مرحباً ${o.delivery.name}، بخصوص طلبك ${o.number} من طلوبي`)} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm"><Icon name="whatsapp" size={14} /> واتساب</a>
      </div>
      <p className="sm">{o.delivery.city} — {o.delivery.address}{o.delivery.notes ? ` — ${o.delivery.notes}` : ''}</p>
      {o.code && <p className="sm muted">كود الطلب: <strong dir="ltr">{o.code}</strong> · {dt(o.createdAt)}</p>}
      <ul className="sm">{o.lines.map((l) => <li key={l.productId + l.variantId}>{l.name} · {l.variantName} × {l.qty} · {formatPrice(l.price)}{l.preorder ? ' (حجز مسبق)' : ''}</li>)}</ul>
      {issues.length > 0 && <div className="alert sm"><strong>تنبيه أسعار:</strong><ul>{issues.map((t) => <li key={t}>{t}</li>)}</ul></div>}
      <OrderMoney o={o} />

      {canOrders && o.deliveryFee !== undefined && o.status !== 'cancelled' && (
        <div className="row2 align-end">
          <Field label={o.deliveryFee === null ? 'حدّد سعر التوصيل (د.ل)' : 'سعر التوصيل لهذا الطلب (د.ل)'}>
            <input type="number" inputMode="decimal" min={0} value={fee} onChange={(e) => setFee(e.target.value)} />
          </Field>
          <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => {
            const n = fee.trim() === '' ? null : Number(fee);
            if (n !== null && !isValidFee(n)) return showToast('أدخل سعراً صحيحاً');
            void run(async () => onPatch(await setOrderFee(o, n, actor)), 'تم حفظ سعر التوصيل');
          }}>حفظ السعر</button>
        </div>
      )}

      <div className="pay-box">
        <div className="order-pay"><span><strong>{PAYMENT_LABEL[o.payment] ?? o.payment}</strong></span><PayPill o={o} /></div>
        {o.transferRef && <p className="sm">رقم الحوالة: <strong dir="ltr">{o.transferRef}</strong></p>}
        {o.paidAt && <p className="sm ok-text"><Icon name="check" size={14} /> أُكِّد الدفع {dt(o.paidAt)}{o.paidByName ? ` · بواسطة ${o.paidByName}` : ''}</p>}
        {o.paymentNote && ps === 'rejected' && <p className="sm">سبب الرفض: {o.paymentNote}</p>}
        {canPay && o.hasProof && (proof === undefined
          ? <button className="btn btn-outline btn-sm" onClick={() => getProof(o.id).then(setProof).catch((x) => { showToast(authErrorMessage(x)); setProof(null); })}><Icon name="image" size={18} /> عرض صورة الإثبات</button>
          : proof ? <a href={proof} target="_blank" rel="noreferrer" className="proof-view"><img src={proof} alt="إثبات الحوالة" /></a> : <p className="muted sm">لا توجد صورة.</p>)}
        {o.payment === 'bank' && !o.hasProof && ps !== 'paid' && <p className="muted sm">بانتظار أن يرفع العميل صورة إثبات التحويل.</p>}
        {canPay && o.payment === 'bank' && o.status !== 'cancelled' && ps !== 'paid' && (
          <div className="row2">
            <button className="btn btn-brand btn-sm" disabled={busy || !o.hasProof} onClick={() => void confirmPaid()}><Icon name="check" size={16} /> تأكيد وصول الحوالة</button>
            <button className="btn btn-outline btn-sm" disabled={busy || ps === 'rejected' || !o.hasProof} onClick={() => void reject()}><Icon name="close" size={16} /> رفض مع السبب</button>
          </div>
        )}
        {canPay && o.payment === 'cod' && ps !== 'paid' && o.status === 'delivered' && (
          <button className="btn btn-outline btn-sm" disabled={busy} onClick={() => void codPaid()}>تسجيل استلام المبلغ</button>
        )}
        {!canPay && o.payment === 'bank' && <p className="muted sm">مراجعة التحويلات ليست ضمن صلاحياتك.</p>}
      </div>

      {o.status === 'cancelled' ? (
        <p className="note sm">الطلب ملغي{o.cancelledBy === 'customer' ? ' من العميل' : ''}{o.cancelReason ? ` — السبب: ${o.cancelReason}` : ''}{o.restocked === true ? ' · أُعيدت الكميات للمخزون' : o.restocked === false ? ' · جارٍ إعادة المخزون' : ''}.</p>
      ) : canOrders && (
        <>
          <label className="field"><span>تغيير الحالة</span>
            <select value={o.status} disabled={busy} onChange={(e) => void changeStatus(e.target.value as OrderStatus)}>
              {SETTABLE.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
            </select>
          </label>
          {o.status !== 'delivered'
            ? <button className="btn btn-outline btn-sm danger" disabled={busy} onClick={() => void cancel()}><Icon name="close" size={16} /> إلغاء الطلب (مع السبب)</button>
            : <p className="muted sm">الطلب المستلم لا يُلغى (لأن الكميات خرجت فعلاً من المخزون). للاسترجاع عدّل المخزون يدوياً من «المنتجات والمخزون».</p>}
        </>
      )}

      <details className="tl-box" open>
        <summary>السجل الزمني الكامل</summary>
        <Timeline o={o} showBy />
      </details>

      <div className="row-btns">
        <Link to={`/invoice/${o.id}`} className="btn btn-outline btn-sm"><Icon name="print" size={16} /> الفاتورة / ورقة التوصيل</Link>
        {canDelete && <button className="btn btn-outline btn-sm danger" disabled={busy} onClick={() => void remove()}><Icon name="trash" size={16} /> حذف الطلب</button>}
      </div>
    </div>
  );
}

const blankProduct = (): Product => ({
  id: '', name: '', description: '', categoryId: '', price: 0, images: [], featured: false, preorder: false, active: true,
  variants: [{ id: 'default', name: 'افتراضي', stock: 0 }], createdAt: Date.now(),
});

type StockView = 'all' | 'low' | 'out' | 'hidden';
const lowVariants = (p: Product) => (p.preorder ? [] : p.variants.filter((v) => v.stock <= LOW_AT));

function Products({ canEdit }: { canEdit: boolean }) {
  const { categories, showToast, reloadCatalog, actor } = useStore();
  const [list, setList] = useState<Product[] | null>(null);
  const [edit, setEdit] = useState<Product | null>(null);
  const [q, setQ] = useState('');
  const [view, setView] = useState<StockView>('all');
  const [busy, setBusy] = useState<string | null>(null);
  const [dialog, ask] = useConfirm();
  const load = useCallback(() => listProducts(true).then(setList).catch((e) => { showToast(authErrorMessage(e)); setList([]); }), [showToast]);
  useEffect(() => { void load(); }, [load]);

  if (edit) return <ProductForm p={edit} categories={categories} onDone={async (saved) => { setEdit(null); if (saved) { await load(); await reloadCatalog(); } }} />;

  const all = list ?? [];
  const low = all.filter((p) => p.active && lowVariants(p).some((v) => v.stock > 0));
  const out = all.filter((p) => p.active && lowVariants(p).some((v) => v.stock <= 0));
  const shown = all.filter((p) => {
    if (q && !`${p.name} ${p.id}`.toLowerCase().includes(q.trim().toLowerCase())) return false;
    if (view === 'low') return low.includes(p);
    if (view === 'out') return out.includes(p);
    if (view === 'hidden') return !p.active;
    return true;
  });

  // نسخ منتج: نسخة مخفية بنفس البيانات وصور منسوخة ومخزون صفر
  const copy = async (p: Product) => {
    setBusy(p.id);
    try {
      const images = await Promise.all(p.images.map(async (src) => (src.startsWith('fs:') ? uploadProductImage(await resolveImage(src)) : src)));
      const map = new Map(p.images.map((src, i) => [src, images[i]]));
      setEdit({ ...p, id: '', name: `${p.name} (نسخة)`, images, active: false, createdAt: Date.now(),
        variants: p.variants.map((v) => ({ ...v, stock: 0, image: v.image ? map.get(v.image) : undefined })) });
    } catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(null); }
  };
  const remove = async (p: Product) => {
    const r = await ask({ title: `حذف «${p.name}» نهائياً`, danger: true, confirmText: 'حذف المنتج', typeToConfirm: 'حذف',
      impact: ['يختفي المنتج من المتجر ومن السلال', `يُحذف مخزون ${p.variants.length} خيار وصور المنتج المرفوعة`, 'الطلبات السابقة تبقى كما هي بأسعارها',
        'لإخفائه مؤقتاً استخدم «ظاهر في المتجر» بدلاً من الحذف'] });
    if (r === false) return;
    setBusy(p.id);
    try { await deleteProduct(p, actor); showToast('حُذف المنتج'); await load(); await reloadCatalog(); }
    catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(null); }
  };

  return (
    <>
      {dialog}
      {(low.length > 0 || out.length > 0) && (
        <div className="alert warn sm" role="status">
          <Icon name="box" size={16} /> {out.length > 0 && <>نفد خيار في <strong>{out.length}</strong> منتج. </>}{low.length > 0 && <>مخزون منخفض (≤ {LOW_AT}) في <strong>{low.length}</strong> منتج.</>}
        </div>
      )}
      {canEdit && <button className="btn btn-brand btn-block" onClick={() => setEdit(blankProduct())}><Icon name="plus" size={18} /> منتج جديد</button>}
      <div className="search"><Icon name="search" size={18} /><input type="search" aria-label="بحث في المنتجات" placeholder="ابحث باسم المنتج" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="chips">
        {([['all', `الكل ${all.length}`], ['low', `منخفض ${low.length}`], ['out', `نافد ${out.length}`], ['hidden', 'مخفي']] as [StockView, string][]).map(([k, l]) => (
          <button key={k} className={view === k ? 'chip on' : 'chip'} onClick={() => setView(k)}>{l}</button>
        ))}
      </div>
      {list === null ? <div className="skel" /> : (
        <div className="stack">
          {shown.map((p) => (
            <div key={p.id} className="a-card">
              <div className="a-prod">
                <Img src={p.images[0] ?? './brand/mascot.webp'} alt="" />
                <span><strong>{p.name}</strong><small>{formatPrice(p.price)}{!p.active ? ' · مخفي' : ''}{p.preorder ? ' · حجز مسبق' : ''}{p.featured ? ' · مميز' : ''}{p.suggested ? ' · مقترح' : ''}</small></span>
                {canEdit && <div className="row-btns tight">
                  <button className="icon-btn sm" aria-label={`تعديل ${p.name}`} onClick={() => setEdit(p)}><Icon name="edit" size={18} /></button>
                  <button className="icon-btn sm" aria-label={`نسخ ${p.name}`} disabled={busy === p.id} onClick={() => void copy(p)}><Icon name="copyItem" size={18} /></button>
                  <button className="icon-btn sm danger" aria-label={`حذف ${p.name}`} disabled={busy === p.id} onClick={() => void remove(p)}><Icon name="trash" size={18} /></button>
                </div>}
              </div>
              <div className="stock-rows">
                {p.variants.map((v) => (
                  <label key={v.id} className={!p.preorder && v.stock <= 0 ? 'stock-row out' : !p.preorder && v.stock <= LOW_AT ? 'stock-row low' : 'stock-row'}>
                    <span>{v.hex && <i style={{ background: v.hex }} />}{v.name}{v.size ? ` · ${v.size}` : ''}</span>
                    <input type="number" inputMode="numeric" min={0} defaultValue={v.stock} aria-label={`مخزون ${p.name} ${v.name}`}
                      onBlur={async (e) => {
                        const q = Math.max(0, Math.floor(Number(e.target.value) || 0));
                        if (q === v.stock) return;
                        try { await setStock(p.id, v.id, q); v.stock = q; showToast('تم تحديث المخزون'); void reloadCatalog(); } catch (x) { showToast(authErrorMessage(x)); }
                      }} />
                  </label>
                ))}
              </div>
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function slug(s: string) {
  return s.trim().toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, '-').replace(/^-|-$/g, '') || `p${Date.now()}`;
}

function uniqueSlug(name: string) { return `${slug(name)}-${Date.now().toString(36).slice(-4)}`; }

function SpecsEditor({ specs, onChange }: { specs: ProductSpec[]; onChange: (s: ProductSpec[]) => void }) {
  const set = (i: number, p: Partial<ProductSpec>) => onChange(specs.map((x, j) => (j === i ? { ...x, ...p } : x)));
  return (
    <div className="field">
      <span>المواصفات <small className="muted">(اختياري — مثال: المقاس · 21×15 سم)</small></span>
      {specs.map((x, i) => (
        <div key={i} className="spec-row">
          <input aria-label={`اسم المواصفة ${i + 1}`} placeholder="الخاصية" maxLength={40} value={x.k} onChange={(e) => set(i, { k: e.target.value })} />
          <input aria-label={`قيمة المواصفة ${i + 1}`} placeholder="القيمة" maxLength={120} value={x.v} onChange={(e) => set(i, { v: e.target.value })} />
          <button type="button" className="icon-btn sm" aria-label={`حذف المواصفة ${i + 1}`} onClick={() => onChange(specs.filter((_, j) => j !== i))}><Icon name="trash" size={16} /></button>
        </div>
      ))}
      {specs.length < 20 && <button type="button" className="btn btn-outline btn-sm" onClick={() => onChange([...specs, { k: '', v: '' }])}><Icon name="plus" size={16} /> إضافة مواصفة</button>}
    </div>
  );
}

function ProductForm({ p, categories, onDone }: { p: Product; categories: Category[]; onDone: (saved: boolean) => void }) {
  const { showToast } = useStore();
  const [f, setF] = useState<Product>(p);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(0);
  const [urlInput, setUrlInput] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  // صور رُفعت في هذه الجلسة (تُحذف إن أُلغي التعديل) وصور قديمة أُزيلت (تُحذف بعد الحفظ)
  const fresh = useRef(new Set<string>());
  const removed = useRef(new Set<string>());
  const isNew = !p.id;
  const up = (patch: Partial<Product>) => setF((x) => ({ ...x, ...patch }));

  const addFiles = async (files: FileList | null) => {
    const list = [...(files ?? [])].slice(0, 12);
    if (!list.length) return;
    setUploading((n) => n + list.length);
    for (const file of list) {
      try {
        const data = await compressImage(file, { maxDim: 1400, maxBytes: 400_000 });
        const ref = await uploadProductImage(data);
        fresh.current.add(ref);
        setF((x) => ({ ...x, images: [...x.images, ref] }));
      } catch (x) { showToast(x instanceof ImageError ? x.message : authErrorMessage(x)); }
      finally { setUploading((n) => n - 1); }
    }
  };
  const removeImage = (src: string) => {
    if (fresh.current.has(src)) { fresh.current.delete(src); void deleteProductImage(src).catch(() => undefined); }
    else removed.current.add(src);
    setF((x) => ({ ...x, images: x.images.filter((i) => i !== src), variants: x.variants.map((v) => (v.image === src ? { ...v, image: undefined } : v)) }));
  };
  const makeFirst = (src: string) => setF((x) => ({ ...x, images: [src, ...x.images.filter((i) => i !== src)] }));
  const cancel = () => { fresh.current.forEach((src) => void deleteProductImage(src).catch(() => undefined)); onDone(false); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.name.trim() || f.price <= 0 || !f.categoryId) return showToast('يُرجى إدخال الاسم والسعر والتصنيف');
    setBusy(true);
    try {
      const specs = (f.specs ?? []).map((x) => ({ k: x.k.trim(), v: x.v.trim() })).filter((x) => x.k && x.v);
      const id = f.id || uniqueSlug(f.name);
      await saveProduct({ ...f, id, specs, images: f.images.filter(Boolean), variants: f.variants.map((v, i) => ({ ...v, id: v.id || `v${i}` })) });
      removed.current.forEach((src) => void deleteProductImage(src).catch(() => undefined));
      fresh.current.clear();
      showToast('تم الحفظ'); onDone(true);
    } catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };

  return (
    <form className="form" onSubmit={save}>
      <h2>{isNew ? 'منتج جديد' : 'تعديل المنتج'}</h2>
      <Field label="اسم المنتج"><input value={f.name} onChange={(e) => up({ name: e.target.value })} /></Field>
      <Field label="الوصف"><textarea rows={3} value={f.description} onChange={(e) => up({ description: e.target.value })} /></Field>
      <div className="row2">
        <Field label="السعر (د.ل)"><input type="number" inputMode="decimal" min={0} value={f.price || ''} onChange={(e) => up({ price: Number(e.target.value) })} /></Field>
        <Field label="التصنيف"><select value={f.categoryId} onChange={(e) => up({ categoryId: e.target.value })}><option value="">اختر</option>{categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}</select></Field>
      </div>
      <div className="field">
        <span>صور المنتج <small className="muted">(الأولى تظهر في البطاقة)</small></span>
        <div className="img-manager">
          {f.images.map((src, i) => (
            <div key={src + i} className="img-tile">
              <Img src={src} alt={`صورة ${i + 1}`} />
              <span className="img-n">{i + 1}</span>
              <div className="img-acts">
                {i > 0 && <button type="button" aria-label={`اجعل الصورة ${i + 1} الأولى`} onClick={() => makeFirst(src)}>★</button>}
                <button type="button" aria-label={`حذف الصورة ${i + 1}`} onClick={() => removeImage(src)}><Icon name="trash" size={14} /></button>
              </div>
            </div>
          ))}
          {Array.from({ length: uploading }, (_, i) => <div key={`u${i}`} className="img-tile"><span className="img-loading" /></div>)}
          <button type="button" className="img-add" onClick={() => fileInput.current?.click()}><Icon name="plus" size={22} /><small>إضافة صور</small></button>
        </div>
        <input ref={fileInput} type="file" accept="image/*" multiple hidden aria-label="رفع صور المنتج" onChange={(e) => { void addFiles(e.target.files); e.target.value = ''; }} />
      </div>
      <div className="coupon-row">
        <input dir="ltr" aria-label="رابط صورة" placeholder="أو الصق رابط صورة https://" value={urlInput} onChange={(e) => setUrlInput(e.target.value)} />
        <button type="button" className="btn btn-outline btn-sm" onClick={() => {
          const u = urlInput.trim();
          if (!/^(https:\/\/|\.\/)\S+$/.test(u)) return showToast('الرابط يجب أن يبدأ بـ https://');
          up({ images: [...f.images, u] }); setUrlInput('');
        }}>إضافة</button>
      </div>
      <Field label="متوافق مع (اختياري)"><input value={f.compatibleWith ?? ''} onChange={(e) => up({ compatibleWith: e.target.value })} /></Field>
      <SpecsEditor specs={f.specs ?? []} onChange={(specs) => up({ specs })} />
      <label className="switch-row"><span>منتج مميز (اختيارات طلوبي)</span><input type="checkbox" checked={f.featured} onChange={(e) => up({ featured: e.target.checked })} /></label>
      <label className="switch-row"><span>منتج مقترح (يظهر في «قد تحتاج أيضاً»)</span><input type="checkbox" checked={!!f.suggested} onChange={(e) => up({ suggested: e.target.checked })} /></label>
      <label className="switch-row"><span>حجز مسبق</span><input type="checkbox" checked={f.preorder} onChange={(e) => up({ preorder: e.target.checked })} /></label>
      {f.preorder && <Field label="موعد التوفر المتوقع"><input placeholder="مثال: خلال 3 أسابيع" value={f.preorderEta ?? ''} onChange={(e) => up({ preorderEta: e.target.value })} /></Field>}
      <label className="switch-row"><span>ظاهر في المتجر</span><input type="checkbox" checked={f.active} onChange={(e) => up({ active: e.target.checked })} /></label>

      <h3>الألوان والمقاسات والمخزون</h3>
      <p className="muted sm">كل سطر خيار مستقل بمخزونه (مثال: أسود · A5). اترك المقاس فارغاً إن لم يوجد.</p>
      {f.variants.map((v, i) => (
        <div key={i} className="variant-box">
        <div className="variant-row">
          <input aria-label="اسم اللون" placeholder="اللون" value={v.name} onChange={(e) => up({ variants: f.variants.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
          <input aria-label="المقاس أو الخيار" placeholder="المقاس" className="size-in" value={v.size ?? ''} maxLength={30} onChange={(e) => up({ variants: f.variants.map((x, j) => (j === i ? { ...x, size: e.target.value || undefined } : x)) })} />
          <input aria-label="لون العيّنة" type="color" value={v.hex ?? '#cccccc'} onChange={(e) => up({ variants: f.variants.map((x, j) => (j === i ? { ...x, hex: e.target.value } : x)) })} />
          <input aria-label="المخزون" type="number" min={0} value={v.stock} onChange={(e) => up({ variants: f.variants.map((x, j) => (j === i ? { ...x, stock: Math.max(0, Number(e.target.value) || 0) } : x)) })} />
          <button type="button" className="icon-btn" aria-label="حذف الخيار" disabled={f.variants.length === 1} onClick={() => up({ variants: f.variants.filter((_, j) => j !== i) })}><Icon name="trash" size={18} /></button>
        </div>
          <select className="variant-img" aria-label="صورة هذا اللون" value={v.image ? String(f.images.indexOf(v.image)) : ''}
            onChange={(e) => up({ variants: f.variants.map((x, j) => (j === i ? { ...x, image: e.target.value === '' ? undefined : f.images[Number(e.target.value)] } : x)) })}>
            <option value="">صورة هذا اللون: بدون</option>
            {f.images.map((_, k) => <option key={k} value={k}>صورة هذا اللون: رقم {k + 1}</option>)}
          </select>
        </div>
      ))}
      <button type="button" className="btn btn-outline btn-sm" onClick={() => up({ variants: [...f.variants, { id: `v${Date.now()}`, name: '', stock: 0 }] })}><Icon name="plus" size={16} /> إضافة لون / مقاس</button>

      <div className="row2 gap-top">
        <button type="button" className="btn btn-outline" onClick={cancel}>إلغاء</button>
        <button className="btn btn-brand" disabled={busy || uploading > 0}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
      </div>
    </form>
  );
}

function Categories() {
  const { categories, showToast, reloadCatalog } = useStore();
  const [f, setF] = useState<Category>({ id: '', name: '', note: '', image: '', order: categories.length + 1, tone: 'cream' });
  const save = async (c: Category) => {
    if (!c.name.trim()) return showToast('أدخل اسم التصنيف');
    try { await saveCategory({ ...c, id: c.id || slug(c.name) }); showToast('تم الحفظ'); await reloadCatalog(); setF({ id: '', name: '', note: '', image: '', order: categories.length + 2, tone: 'cream' }); }
    catch (x) { showToast(authErrorMessage(x)); }
  };
  return (
    <div className="stack">
      {categories.map((c) => (
        <button key={c.id} className="a-card a-card-head" onClick={() => setF(c)}>
          <span><strong>{c.name}</strong><small>{c.note}</small></span><Icon name="edit" size={18} />
        </button>
      ))}
      <form className="form a-card pad" onSubmit={(e) => { e.preventDefault(); void save(f); }}>
        <h3>{f.id ? `تعديل «${f.name}»` : 'تصنيف جديد'}</h3>
        <Field label="الاسم"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></Field>
        <Field label="وصف قصير"><input value={f.note ?? ''} onChange={(e) => setF({ ...f, note: e.target.value })} /></Field>
        <Field label="رابط الصورة (اختياري)"><input dir="ltr" value={f.image ?? ''} onChange={(e) => setF({ ...f, image: e.target.value })} /></Field>
        <div className="row2">
          <Field label="الترتيب"><input type="number" value={f.order} onChange={(e) => setF({ ...f, order: Number(e.target.value) })} /></Field>
          <Field label="الشكل"><select value={f.tone} onChange={(e) => setF({ ...f, tone: e.target.value as Category['tone'] })}><option value="cream">كريمي</option><option value="dark">داكن</option><option value="brand">عنابي</option></select></Field>
        </div>
        <button className="btn btn-brand btn-block">حفظ التصنيف</button>
      </form>
    </div>
  );
}
