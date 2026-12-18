import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import {
  authErrorMessage, cancelAndRestock, deleteProductImage, getProof, listProducts, uploadProductImage, listUsers, reviewPayment, saveCategory, saveProduct, setOrderFee, setOrderStatus, setRole, setStock,
} from '../lib/api';
import { canAssignRole, formatPrice, hasRole, isValidFee, orderPriceIssues, PAYMENT_LABEL, paymentStatusOf, STATUS_LABEL } from '../lib/logic';
import { useStore } from '../lib/store';
import type { Category, Order, OrderStatus, Product, Role, UserProfile } from '../lib/types';
import { Field } from './Checkout';
import { Img } from '../components/Img';
import { OrderMoney, PaymentPill } from './Account';
import { AdsAdmin, DeliveryAdmin, PaymentsAdmin, StoreInfoAdmin } from './AdminSettings';
import { AlertsAdmin, CouponsAdmin, SalesAdmin } from './AdminExtra';
import { compressImage, ImageError } from '../lib/image';

type Tab = 'orders' | 'sales' | 'products' | 'alerts' | 'categories' | 'delivery' | 'payments' | 'coupons' | 'ads' | 'store' | 'users';
const ROLE_LABEL: Record<Role, string> = { owner: 'المالك', admin: 'مدير', staff: 'موظف', customer: 'عميل' };
const STATUSES = Object.keys(STATUS_LABEL) as OrderStatus[];
/** الحالات التي تُختار من القائمة (الإلغاء له زر خاص لأنه يعيد المخزون) */
const SETTABLE = STATUSES.filter((s) => s !== 'cancelled');

export function Admin() {
  const { user, authReady } = useStore();
  const [tab, setTab] = useState<Tab>('orders');
  if (!authReady) return <div className="page"><div className="skel tall" /></div>;
  if (!user || !hasRole(user.role, 'staff')) return <Navigate to="/account" replace />;
  const isAdmin = hasRole(user.role, 'admin');
  const tabs: { k: Tab; label: string; show: boolean }[] = [
    { k: 'orders', label: 'الطلبات', show: true },
    { k: 'sales', label: 'المبيعات', show: isAdmin },
    { k: 'products', label: isAdmin ? 'المنتجات' : 'المخزون', show: true },
    { k: 'alerts', label: 'طلبات التوفر', show: true },
    { k: 'categories', label: 'التصنيفات', show: isAdmin },
    { k: 'delivery', label: 'إدارة التوصيل', show: isAdmin },
    { k: 'payments', label: 'طرق الدفع', show: isAdmin },
    { k: 'coupons', label: 'أكواد الخصم', show: isAdmin },
    { k: 'ads', label: 'إعلانات الرئيسية', show: isAdmin },
    { k: 'store', label: 'التواصل والصفحات', show: isAdmin },
    { k: 'users', label: 'المستخدمون', show: isAdmin },
  ];
  return (
    <div className="page fade admin">
      <div className="chips">
        {tabs.filter((t) => t.show).map((t) => <button key={t.k} className={tab === t.k ? 'chip on' : 'chip'} onClick={() => setTab(t.k)}>{t.label}</button>)}
      </div>
      {tab === 'orders' && <Orders isAdmin={isAdmin} />}
      {tab === 'sales' && isAdmin && <SalesAdmin />}
      {tab === 'products' && <Products canEdit={isAdmin} />}
      {tab === 'alerts' && <AlertsAdmin />}
      {tab === 'coupons' && isAdmin && <CouponsAdmin />}
      {tab === 'categories' && isAdmin && <Categories />}
      {tab === 'delivery' && isAdmin && <DeliveryAdmin />}
      {tab === 'payments' && isAdmin && <PaymentsAdmin isOwner={user.role === 'owner'} />}
      {tab === 'ads' && isAdmin && <AdsAdmin />}
      {tab === 'store' && isAdmin && <StoreInfoAdmin />}
      {tab === 'users' && isAdmin && <Users me={user} />}
    </div>
  );
}

type OrderFilter = OrderStatus | 'open' | 'review' | 'nofee' | 'all';

function Orders({ isAdmin }: { isAdmin: boolean }) {
  const { showToast, liveOrders, reloadCatalog } = useStore();
  const [patches, setPatches] = useState<Record<string, Partial<Order>>>({});
  const [filter, setFilter] = useState<OrderFilter>('open');
  const [open, setOpen] = useState<string | null>(null);
  const restocking = useRef(new Set<string>());
  // الطلبات تصل مباشرة؛ التعديلات المحلية تُعرض فوراً حتى يصل التحديث
  useEffect(() => { setPatches({}); }, [liveOrders]);
  const list = liveOrders?.map((o) => (patches[o.id] ? { ...o, ...patches[o.id] } : o)) ?? null;
  const patch = (id: string, p: Partial<Order>) => setPatches((x) => ({ ...x, [id]: { ...x[id], ...p } }));

  // طلبات ألغاها العملاء: نعيد كمياتها للمخزون تلقائياً
  useEffect(() => {
    for (const o of liveOrders ?? []) {
      if (o.status !== 'cancelled' || o.restocked !== false || restocking.current.has(o.id)) continue;
      restocking.current.add(o.id);
      cancelAndRestock(o).then(() => { showToast(`أعدنا مخزون الطلب الملغي #${o.number}`); void reloadCatalog(); })
        .catch(() => restocking.current.delete(o.id));
    }
  }, [liveOrders, showToast, reloadCatalog]);
  const shown = (list ?? []).filter((o) => {
    switch (filter) {
      case 'all': return true;
      case 'open': return !['delivered', 'cancelled'].includes(o.status);
      case 'review': return paymentStatusOf(o) === 'pending_review';
      case 'nofee': return o.deliveryFee === null && o.status !== 'cancelled';
      default: return o.status === filter;
    }
  });
  const nReview = (list ?? []).filter((o) => paymentStatusOf(o) === 'pending_review').length;

  return (
    <>
      <label className="field inline"><span>عرض</span>
        <select value={filter} onChange={(e) => setFilter(e.target.value as OrderFilter)}>
          <option value="open">الطلبات المفتوحة</option>
          <option value="review">حوالات بانتظار المراجعة{nReview ? ` (${nReview})` : ''}</option>
          <option value="nofee">بانتظار تحديد سعر التوصيل</option>
          {STATUSES.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}
          <option value="all">كل الطلبات</option>
        </select>
      </label>
      {list === null ? <div className="skel" /> : !shown.length ? <p className="muted">لا توجد طلبات هنا.</p> : (
        <div className="stack">
          {shown.map((o) => (
            <div key={o.id} className="a-card">
              <button className="a-card-head" onClick={() => setOpen(open === o.id ? null : o.id)} aria-expanded={open === o.id}>
                <span><strong dir="ltr">#{o.number}</strong><small>{o.delivery.name} · {o.delivery.city}</small></span>
                <span className="end"><strong>{formatPrice(o.total ?? o.subtotal)}{o.total == null ? ' +' : ''}</strong><small className="pill pill-brand-soft">{STATUS_LABEL[o.status]}</small></span>
              </button>
              {open === o.id && <OrderDetail o={o} isAdmin={isAdmin} onPatch={(p) => patch(o.id, p)} />}
            </div>
          ))}
        </div>
      )}
    </>
  );
}

function OrderDetail({ o, isAdmin, onPatch }: { o: Order; isAdmin: boolean; onPatch: (p: Partial<Order>) => void }) {
  const { showToast, products, reloadCatalog } = useStore();
  const [proof, setProof] = useState<string | null | undefined>(undefined);
  const [note, setNote] = useState(o.paymentNote ?? '');
  const [fee, setFee] = useState(o.deliveryFee != null ? String(o.deliveryFee) : '');
  const issues = orderPriceIssues(o, products);
  const ps = paymentStatusOf(o);
  const run = async (fn: () => Promise<unknown>, ok: string) => { try { await fn(); showToast(ok); } catch (x) { showToast(authErrorMessage(x)); } };

  return (
    <div className="a-card-body">
      <a href={`tel:${o.delivery.phone}`} className="btn btn-outline btn-sm" dir="ltr">{o.delivery.phone}</a>
      <p className="sm">{o.delivery.city} — {o.delivery.address}{o.delivery.notes ? ` — ${o.delivery.notes}` : ''}</p>
      <ul className="sm">{o.lines.map((l) => <li key={l.productId + l.variantId}>{l.name} · {l.variantName} × {l.qty} · {formatPrice(l.price)}{l.preorder ? ' (حجز مسبق)' : ''}</li>)}</ul>
      {issues.length > 0 && <div className="alert sm"><strong>تنبيه أسعار:</strong><ul>{issues.map((t) => <li key={t}>{t}</li>)}</ul></div>}
      <OrderMoney o={o} />

      {isAdmin && o.deliveryFee !== undefined && o.status !== 'cancelled' && (
        <div className="row2 align-end">
          <Field label={o.deliveryFee === null ? 'حدّد سعر التوصيل (د.ل)' : 'سعر التوصيل لهذا الطلب (د.ل)'}>
            <input type="number" inputMode="decimal" min={0} value={fee} onChange={(e) => setFee(e.target.value)} />
          </Field>
          <button className="btn btn-outline btn-sm" onClick={() => {
            const n = fee.trim() === '' ? null : Number(fee);
            if (n !== null && !isValidFee(n)) return showToast('اكتب سعراً صحيحاً');
            void run(async () => onPatch(await setOrderFee(o, n)), 'تم حفظ سعر التوصيل');
          }}>حفظ السعر</button>
        </div>
      )}

      <div className="pay-box">
        <div className="order-pay"><span><strong>{PAYMENT_LABEL[o.payment] ?? o.payment}</strong></span><PaymentPill o={o} /></div>
        {o.transferRef && <p className="sm">رقم الحوالة: <strong dir="ltr">{o.transferRef}</strong></p>}
        {isAdmin && o.hasProof && (proof === undefined
          ? <button className="btn btn-outline btn-sm" onClick={() => getProof(o.id).then(setProof).catch((x) => { showToast(authErrorMessage(x)); setProof(null); })}><Icon name="image" size={18} /> عرض صورة الإثبات</button>
          : proof ? <a href={proof} target="_blank" rel="noreferrer" className="proof-view"><img src={proof} alt="إثبات الحوالة" /></a> : <p className="muted sm">لا توجد صورة.</p>)}
        {o.payment === 'bank' && !o.transferRef && !o.hasProof && <p className="muted sm">لم يرسل العميل بيانات الحوالة بعد.</p>}
        {isAdmin && o.payment === 'bank' && (
          <>
            <Field label="ملاحظة للعميل (مثلاً سبب الرفض)"><input value={note} maxLength={280} onChange={(e) => setNote(e.target.value)} /></Field>
            <div className="row2">
              <button className="btn btn-brand btn-sm" disabled={ps === 'paid'} onClick={() => void run(async () => { await reviewPayment(o.id, 'paid', ''); onPatch({ paymentStatus: 'paid', paymentNote: '' }); }, 'تم تأكيد وصول الحوالة')}>
                <Icon name="check" size={16} /> تأكيد وصول الحوالة</button>
              <button className="btn btn-outline btn-sm" disabled={ps === 'rejected'} onClick={() => void run(async () => { await reviewPayment(o.id, 'rejected', note); onPatch({ paymentStatus: 'rejected', paymentNote: note }); }, 'تم رفض الإثبات')}>
                <Icon name="close" size={16} /> رفض الإثبات</button>
            </div>
          </>
        )}
        {isAdmin && o.payment === 'cod' && ps !== 'paid' && o.status === 'delivered' && (
          <button className="btn btn-outline btn-sm" onClick={() => void run(async () => { await reviewPayment(o.id, 'paid', ''); onPatch({ paymentStatus: 'paid' }); }, 'تم تسجيل الدفع')}>تسجيل استلام المبلغ</button>
        )}
        {!isAdmin && o.payment === 'bank' && <p className="muted sm">مراجعة الحوالات من صلاحية المدير أو المالك.</p>}
      </div>

      {o.status === 'cancelled' ? (
        <p className="note sm">الطلب ملغي{o.cancelledBy === 'customer' ? ' من العميل' : ''}{o.restocked === true ? ' وأُعيدت الكميات للمخزون' : o.restocked === false ? ' — جارٍ إعادة المخزون' : ''}.</p>
      ) : (
        <>
          <label className="field"><span>تغيير الحالة</span>
            <select value={o.status} onChange={(e) => {
              const st = e.target.value as OrderStatus;
              void run(async () => { await setOrderStatus(o.id, st); onPatch({ status: st }); }, 'تم تحديث الحالة');
            }}>{SETTABLE.map((s) => <option key={s} value={s}>{STATUS_LABEL[s]}</option>)}</select>
          </label>
          <button className="btn btn-outline btn-sm danger" onClick={() => {
            if (!window.confirm(`إلغاء الطلب #${o.number} وإعادة الكميات للمخزون؟ لا يمكن التراجع.`)) return;
            void run(async () => { onPatch(await cancelAndRestock(o)); void reloadCatalog(); }, 'أُلغي الطلب وأُعيد المخزون');
          }}><Icon name="close" size={16} /> إلغاء الطلب وإعادة المخزون</button>
        </>
      )}
      <Link to={`/invoice/${o.id}`} className="btn btn-outline btn-sm"><Icon name="print" size={16} /> طباعة الفاتورة / ورقة التوصيل</Link>
    </div>
  );
}

const blankProduct = (): Product => ({
  id: '', name: '', description: '', categoryId: '', price: 0, images: [], featured: false, preorder: false, active: true,
  variants: [{ id: 'default', name: 'افتراضي', stock: 0 }], createdAt: Date.now(),
});

function Products({ canEdit }: { canEdit: boolean }) {
  const { categories, showToast, reloadCatalog } = useStore();
  const [list, setList] = useState<Product[] | null>(null);
  const [edit, setEdit] = useState<Product | null>(null);
  const load = useCallback(() => listProducts(true).then(setList).catch((e) => { showToast(authErrorMessage(e)); setList([]); }), [showToast]);
  useEffect(() => { void load(); }, [load]);

  if (edit) return <ProductForm p={edit} categories={categories} onDone={async (saved) => { setEdit(null); if (saved) { await load(); await reloadCatalog(); } }} />;

  return (
    <>
      {canEdit && <button className="btn btn-brand btn-block" onClick={() => setEdit(blankProduct())}><Icon name="plus" size={18} /> منتج جديد</button>}
      {list === null ? <div className="skel" /> : (
        <div className="stack">
          {list.map((p) => (
            <div key={p.id} className="a-card">
              <div className="a-prod">
                <Img src={p.images[0] ?? './brand/mascot.webp'} alt="" />
                <span><strong>{p.name}</strong><small>{formatPrice(p.price)}{!p.active ? ' · مخفي' : ''}{p.preorder ? ' · حجز مسبق' : ''}</small></span>
                {canEdit && <button className="icon-btn" aria-label={`تعديل ${p.name}`} onClick={() => setEdit(p)}><Icon name="edit" size={18} /></button>}
              </div>
              <div className="stock-rows">
                {p.variants.map((v) => (
                  <label key={v.id} className="stock-row">
                    <span>{v.hex && <i style={{ background: v.hex }} />}{v.name}</span>
                    <input type="number" inputMode="numeric" min={0} defaultValue={v.stock} aria-label={`مخزون ${v.name}`}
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
    if (!f.name.trim() || f.price <= 0 || !f.categoryId) return showToast('أكمل الاسم والسعر والتصنيف');
    setBusy(true);
    try {
      await saveProduct({ ...f, id: f.id || slug(f.name), images: f.images.filter(Boolean), variants: f.variants.map((v, i) => ({ ...v, id: v.id || `v${i}` })) });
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
      <label className="switch-row"><span>منتج مميز (اختيارات طلوبي)</span><input type="checkbox" checked={f.featured} onChange={(e) => up({ featured: e.target.checked })} /></label>
      <label className="switch-row"><span>حجز مسبق</span><input type="checkbox" checked={f.preorder} onChange={(e) => up({ preorder: e.target.checked })} /></label>
      {f.preorder && <Field label="موعد التوفر المتوقع"><input placeholder="مثال: خلال 3 أسابيع" value={f.preorderEta ?? ''} onChange={(e) => up({ preorderEta: e.target.value })} /></Field>}
      <label className="switch-row"><span>ظاهر في المتجر</span><input type="checkbox" checked={f.active} onChange={(e) => up({ active: e.target.checked })} /></label>

      <h3>الألوان والمخزون</h3>
      {f.variants.map((v, i) => (
        <div key={i} className="variant-box">
        <div className="variant-row">
          <input aria-label="اسم اللون" placeholder="اللون" value={v.name} onChange={(e) => up({ variants: f.variants.map((x, j) => (j === i ? { ...x, name: e.target.value } : x)) })} />
          <input aria-label="لون العيّنة" type="color" value={v.hex ?? '#cccccc'} onChange={(e) => up({ variants: f.variants.map((x, j) => (j === i ? { ...x, hex: e.target.value } : x)) })} />
          <input aria-label="المخزون" type="number" min={0} value={v.stock} onChange={(e) => up({ variants: f.variants.map((x, j) => (j === i ? { ...x, stock: Math.max(0, Number(e.target.value) || 0) } : x)) })} />
          <button type="button" className="icon-btn" aria-label="حذف اللون" disabled={f.variants.length === 1} onClick={() => up({ variants: f.variants.filter((_, j) => j !== i) })}><Icon name="trash" size={18} /></button>
        </div>
          <select className="variant-img" aria-label="صورة هذا اللون" value={v.image ? String(f.images.indexOf(v.image)) : ''}
            onChange={(e) => up({ variants: f.variants.map((x, j) => (j === i ? { ...x, image: e.target.value === '' ? undefined : f.images[Number(e.target.value)] } : x)) })}>
            <option value="">صورة هذا اللون: بدون</option>
            {f.images.map((_, k) => <option key={k} value={k}>صورة هذا اللون: رقم {k + 1}</option>)}
          </select>
        </div>
      ))}
      <button type="button" className="btn btn-outline btn-sm" onClick={() => up({ variants: [...f.variants, { id: `v${Date.now()}`, name: '', stock: 0 }] })}><Icon name="plus" size={16} /> إضافة لون</button>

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
    if (!c.name.trim()) return showToast('اكتب اسم التصنيف');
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

function Users({ me }: { me: UserProfile }) {
  const { showToast } = useStore();
  const [list, setList] = useState<UserProfile[] | null>(null);
  const [q, setQ] = useState('');
  const load = useCallback(() => listUsers().then(setList).catch((e) => { showToast(authErrorMessage(e)); setList([]); }), [showToast]);
  useEffect(() => { void load(); }, [load]);
  const shown = (list ?? []).filter((u) => `${u.name} ${u.email}`.toLowerCase().includes(q.toLowerCase()));
  return (
    <>
      <div className="search"><Icon name="search" size={18} /><input aria-label="بحث في المستخدمين" placeholder="ابحث بالاسم أو البريد" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      <div className="stack">
        {shown.map((u) => {
          const options = (['customer', 'staff', 'admin'] as Role[]).filter((r) => r === u.role || canAssignRole(me.role, u.role, r));
          const locked = u.uid === me.uid || options.length <= 1;
          return (
            <div key={u.uid} className="a-card a-card-head">
              <span><strong>{u.name || '—'}</strong><small dir="ltr">{u.email}</small></span>
              {locked ? <span className="pill pill-brand-soft">{ROLE_LABEL[u.role]}</span> : (
                <select aria-label={`دور ${u.email}`} value={u.role} onChange={async (e) => {
                  try { await setRole(u.uid, e.target.value as Role); showToast('تم تحديث الصلاحية'); void load(); } catch (x) { showToast(authErrorMessage(x)); }
                }}>{options.map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}</select>
              )}
            </div>
          );
        })}
      </div>
    </>
  );
}
