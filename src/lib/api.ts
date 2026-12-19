import {
  arrayUnion, collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, orderBy, query, runTransaction, setDoc, updateDoc, where, writeBatch,
  type WriteBatch,
} from 'firebase/firestore';
import {
  createUserWithEmailAndPassword, EmailAuthProvider, onAuthStateChanged, reauthenticateWithCredential, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut as fbSignOut, updatePassword, updateProfile,
} from 'firebase/auth';
import { auth, db, isConfigured } from './firebase';
import { PREVIEW_CATEGORIES, PREVIEW_PRODUCTS } from './seed';
import {
  cartSubtotal, couponDiscount, formatPrice, makeEvent, makeOrderCode, makeOrderNumber, mergeSettings, normalizeCode, orderTotal, STATUS_LABEL,
} from './logic';
import type {
  Address, AppNotification, AuditEntry, BankDetails, Broadcast, CartLine, Category, City, Coupon, CustomerNote, DeliveryInfo, HomeAd, Order,
  OrderStatus, PaymentMethod, PaymentStatus, Perm, Product, Review, Role, StockAlert, StoreSettings, UserProfile,
} from './types';

/** من نفّذ العملية (للسجل الزمني وسجل النشاط) */
export interface Actor { uid: string; name: string }

export class StockError extends Error {
  constructor(public line: CartLine, public available: number) {
    super(`الكمية المتاحة من «${line.name} - ${line.variantName}» هي ${available} فقط. يُرجى تقليل الكمية ثم المتابعة.`);
  }
}

const stockId = (productId: string, variantId: string) => `${productId}__${variantId}`;

/* ------------------------------------------------------------------ */
/* وضع المعاينة: تخزين محلي في المتصفح فقط                              */
/* ------------------------------------------------------------------ */
const LS = 'talloubi-preview-v1';
interface PreviewDb {
  categories: Category[]; products: Product[]; orders: Order[]; users: UserProfile[]; me: string | null;
  cities: City[]; ads: HomeAd[]; settings: Partial<StoreSettings> | null; bank: BankDetails | null; proofs: Record<string, string>;
  images: Record<string, string>; coupons: Coupon[]; favorites: Record<string, string[]>; alerts: StockAlert[];
  notifications: AppNotification[]; broadcasts: Broadcast[]; reviews: Review[]; audit: AuditEntry[]; notes: Record<string, CustomerNote>;
}
export function pdb(): PreviewDb {
  const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LS) : null;
  // لا بيانات افتراضية للمدن أو الإعلانات أو البنك: تُضاف من لوحة الإدارة فقط
  const empty: PreviewDb = { categories: PREVIEW_CATEGORIES, products: PREVIEW_PRODUCTS, orders: [], users: [], me: null, cities: [], ads: [], settings: null, bank: null, proofs: {}, images: {}, coupons: [], favorites: {}, alerts: [], notifications: [], broadcasts: [], reviews: [], audit: [], notes: {} };
  if (raw) try { return { ...empty, ...(JSON.parse(raw) as Partial<PreviewDb>) }; } catch { /* يعاد الإنشاء */ }
  return empty;
}
export function psave(d: PreviewDb) { localStorage.setItem(LS, JSON.stringify(d)); window.dispatchEvent(new Event('talloubi-preview')); }
export const newId = (p: string) => `${p}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const authListeners = new Set<(u: UserProfile | null) => void>();
function pme(d = pdb()) { return d.users.find((u) => u.uid === d.me) ?? null; }
function pnotify() { const u = pme(); authListeners.forEach((f) => f(u)); }

/* ------------------------------------------------------------------ */
/* الإشعارات وسجل النشاط: تُكتب مع العملية نفسها في دفعة واحدة            */
/* ------------------------------------------------------------------ */
export type NotifInput = Pick<AppNotification, 'uid' | 'title' | 'body' | 'link' | 'type' | 'code'>;
export type AuditInput = Pick<AuditEntry, 'action' | 'target' | 'details'>;

export function notifData(n: NotifInput): Omit<AppNotification, 'id'> {
  return { uid: n.uid, title: n.title.slice(0, 120), body: n.body.slice(0, 500), link: n.link, type: n.type, ...(n.code ? { code: n.code } : {}), read: false, createdAt: Date.now() };
}
function auditData(a: Actor, x: AuditInput): Omit<AuditEntry, 'id'> {
  return { at: Date.now(), uid: a.uid, name: (a.name || '').slice(0, 80), action: x.action.slice(0, 80), target: x.target.slice(0, 200), details: x.details.slice(0, 500) };
}
/** يضيف إشعاراً و/أو سجل نشاط إلى دفعة كتابة (أو إلى بيانات المعاينة) */
function sideWrites(batch: WriteBatch | null, actor: Actor | null, opts: { notify?: NotifInput | null; audit?: AuditInput | null }, d?: PreviewDb) {
  if (d) {
    if (opts.notify?.uid) d.notifications.unshift({ id: newId('n'), ...notifData(opts.notify) });
    if (opts.audit && actor) d.audit.unshift({ id: newId('a'), ...auditData(actor, opts.audit) });
    return;
  }
  if (!batch || !db) return;
  if (opts.notify?.uid) batch.set(doc(collection(db, 'notifications')), notifData(opts.notify));
  if (opts.audit && actor) batch.set(doc(collection(db, 'auditLog')), auditData(actor, opts.audit));
}

/** يسجّل عملية إدارية منفردة في سجل النشاط (لا يُفشل العملية الأصلية إن تعذّر) */
export async function logAudit(actor: Actor, x: AuditInput): Promise<void> {
  if (!db) { const d = pdb(); sideWrites(null, actor, { audit: x }, d); psave(d); return; }
  try { await setDoc(doc(collection(db, 'auditLog')), auditData(actor, x)); } catch { /* السجل لا يوقف العمل */ }
}

const orderLink = (id: string) => `/orders/${id}`;
const STATUS_NOTIF: Partial<Record<OrderStatus, string>> = {
  confirmed: 'تم تأكيد طلبك', preparing: 'طلبك قيد التجهيز', ready: 'طلبك جاهز للشحن',
  shipping: 'طلبك في الطريق', delivered: 'تم تسليم طلبك',
};

/* ------------------------------------------------------------------ */
/* الكتالوج                                                             */
/* ------------------------------------------------------------------ */
export async function listCategories(): Promise<Category[]> {
  if (!db) return [...pdb().categories].sort((a, b) => a.order - b.order);
  const snap = await getDocs(query(collection(db, 'categories'), orderBy('order')));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Category, 'id'>) }));
}

export async function listProducts(includeInactive = false): Promise<Product[]> {
  if (!db) return pdb().products.filter((p) => includeInactive || p.active);
  const base = includeInactive ? collection(db, 'products') : query(collection(db, 'products'), where('active', '==', true));
  const [ps, ss] = await Promise.all([getDocs(base), getDocs(collection(db, 'stock'))]);
  const stock = new Map(ss.docs.map((d) => [d.id, (d.data().qty as number) ?? 0]));
  return ps.docs.map((d) => {
    const p = { id: d.id, ...(d.data() as Omit<Product, 'id'>) };
    p.variants = (p.variants ?? []).map((v) => ({ ...v, stock: stock.get(stockId(p.id, v.id)) ?? 0 }));
    return p;
  });
}

export async function getProduct(id: string): Promise<Product | null> {
  const all = await listProducts(true);
  return all.find((p) => p.id === id) ?? null;
}

export async function saveProduct(p: Product): Promise<void> {
  if (!db) {
    const d = pdb(); const i = d.products.findIndex((x) => x.id === p.id);
    if (i === -1) d.products.push(p); else d.products[i] = p;
    psave(d); return;
  }
  const { id, variants, ...rest } = p;
  // Firestore يرفض القيم undefined، فنحذفها قبل الحفظ
  const clean = JSON.parse(JSON.stringify({ ...rest, variants: variants.map(({ stock: _s, ...v }) => v) }));
  await setDoc(doc(db, 'products', id), clean);
  await Promise.all(variants.map((v) => setDoc(doc(db!, 'stock', stockId(id, v.id)), { qty: v.stock, lastOrder: null })));
}

export async function setStock(productId: string, variantId: string, qty: number): Promise<void> {
  if (!db) {
    const d = pdb(); const p = d.products.find((x) => x.id === productId);
    const v = p?.variants.find((x) => x.id === variantId); if (v) v.stock = qty; psave(d); return;
  }
  await setDoc(doc(db, 'stock', stockId(productId, variantId)), { qty, lastOrder: null });
}

export async function saveCategory(c: Category): Promise<void> {
  if (!db) {
    const d = pdb(); const i = d.categories.findIndex((x) => x.id === c.id);
    if (i === -1) d.categories.push(c); else d.categories[i] = c; psave(d); return;
  }
  const { id, ...rest } = c;
  await setDoc(doc(db, 'categories', id), rest);
}

/* ------------------------------------------------------------------ */
/* إعدادات المتجر · المدن · الإعلانات                                    */
/* ------------------------------------------------------------------ */
export async function getSettings(): Promise<StoreSettings> {
  if (!db) return mergeSettings(pdb().settings);
  const snap = await getDoc(doc(db, 'settings', 'public'));
  return mergeSettings(snap.exists() ? (snap.data() as Partial<StoreSettings>) : null);
}

export async function saveSettings(s: StoreSettings): Promise<void> {
  const clean = mergeSettings(s);
  if (!db) { const d = pdb(); d.settings = clean; psave(d); return; }
  await setDoc(doc(db, 'settings', 'public'), clean);
}

/** بيانات البنك: تُقرأ للمسجّلين فقط. تُرجع null إذا لم تُضبط أو تعذّرت القراءة */
export async function getBank(): Promise<BankDetails | null> {
  if (!db) return pdb().bank;
  try {
    const snap = await getDoc(doc(db, 'settings', 'bank'));
    return snap.exists() ? (snap.data() as BankDetails) : null;
  } catch { return null; }
}

export async function saveBank(b: BankDetails): Promise<void> {
  const clean: BankDetails = {
    bankName: b.bankName.trim(), accountName: b.accountName.trim(), accountNumber: b.accountNumber.trim(),
    iban: b.iban.trim(), instructions: b.instructions.trim(),
  };
  if (!db) { const d = pdb(); d.bank = clean; psave(d); return; }
  await setDoc(doc(db, 'settings', 'bank'), clean);
}

export async function listCities(): Promise<City[]> {
  if (!db) return [...pdb().cities].sort((a, b) => a.order - b.order);
  const snap = await getDocs(collection(db, 'cities'));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<City, 'id'>) })).sort((a, b) => a.order - b.order);
}

export async function saveCity(c: City): Promise<City> {
  const id = c.id || (db ? doc(collection(db, 'cities')).id : newId('c'));
  const data = { name: c.name.trim(), fee: c.fee, active: c.active, order: c.order };
  if (!db) {
    const d = pdb(); const i = d.cities.findIndex((x) => x.id === id);
    if (i === -1) d.cities.push({ id, ...data }); else d.cities[i] = { id, ...data };
    psave(d); return { id, ...data };
  }
  await setDoc(doc(db, 'cities', id), data);
  return { id, ...data };
}

/** حذف مدينة لا يمس الطلبات القديمة: كل طلب يحفظ اسم المدينة وسعر التوصيل وقت إنشائه */
export async function deleteCity(id: string): Promise<void> {
  if (!db) { const d = pdb(); d.cities = d.cities.filter((c) => c.id !== id); psave(d); return; }
  await deleteDoc(doc(db, 'cities', id));
}

/** activeOnly=true للمتجر (القواعد تسمح للعامة بقراءة الإعلانات المفعّلة فقط) */
export async function listAds(activeOnly: boolean): Promise<HomeAd[]> {
  if (!db) return pdb().ads.filter((a) => !activeOnly || a.active);
  const base = activeOnly ? query(collection(db, 'ads'), where('active', '==', true)) : collection(db, 'ads');
  const snap = await getDocs(base);
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<HomeAd, 'id'>) })).sort((a, b) => a.order - b.order);
}

export async function saveAd(a: HomeAd): Promise<void> {
  const id = a.id || (db ? doc(collection(db, 'ads')).id : newId('ad'));
  const { id: _i, ...data } = { ...a, title: a.title.trim(), description: a.description.trim(), buttonText: a.buttonText.trim(), link: a.link.trim() };
  if (!db) {
    const d = pdb(); const i = d.ads.findIndex((x) => x.id === id);
    if (i === -1) d.ads.push({ id, ...data }); else d.ads[i] = { id, ...data };
    psave(d); return;
  }
  await setDoc(doc(db, 'ads', id), data);
}

export async function deleteAd(id: string): Promise<void> {
  if (!db) { const d = pdb(); d.ads = d.ads.filter((a) => a.id !== id); psave(d); return; }
  await deleteDoc(doc(db, 'ads', id));
}

/* ------------------------------------------------------------------ */
/* الطلبات — الدفع عند الاستلام أو التحويل المصرفي                        */
/* ------------------------------------------------------------------ */
export class CheckoutChanged extends Error {}

export interface PlaceOrderInput {
  lines: CartLine[];
  delivery: DeliveryInfo;
  uid: string;
  /** null = «مدينة أخرى» (سعر التوصيل يُحدَّد لاحقاً) */
  cityId: string | null;
  /** سعر التوصيل الذي رآه العميل — يُتحقق منه مقابل سعر المدينة الحالي */
  deliveryFee: number | null;
  payment: PaymentMethod;
  transferRef: string;
  /** كود الخصم ('' بدون) والخصم الذي رآه العميل */
  couponCode?: string;
  discount?: number;
  /** معرّف ثابت لمحاولة الطلب: الضغط المتكرر لا ينشئ طلباً مكرراً */
  orderId?: string;
  /** اسم العميل للسجل الزمني */
  actorName?: string;
  phone2?: string;
}

/** معرّف جديد لمحاولة طلب (يُحفظ في صفحة الإتمام لمنع التكرار) */
export function newOrderId(): string {
  return db ? doc(collection(db, 'orders')).id : `p${Date.now()}${Math.floor(Math.random() * 1000)}`;
}

export async function placeOrder(input: PlaceOrderInput): Promise<Order> {
  const { lines, delivery, uid, cityId, deliveryFee, payment } = input;
  if (!lines.length) throw new Error('لا توجد منتجات في طلبك. أضف منتجاً أولاً.');
  if (!uid) throw new Error('يُرجى تسجيل الدخول لإتمام الطلب');
  const transferRef = payment === 'bank' ? input.transferRef.trim().slice(0, 64) : '';
  const subtotal = cartSubtotal(lines);
  const fee = cityId ? deliveryFee : null;
  const couponCode = normalizeCode(input.couponCode ?? '');
  const discount = couponCode ? (input.discount ?? 0) : 0;
  const checkCoupon = (c: Coupon | null) => {
    if (!couponCode) return;
    const r = couponDiscount(c, subtotal);
    if (r.error) throw new CheckoutChanged(r.error);
    if (r.discount !== discount) throw new CheckoutChanged('تغيّرت قيمة الخصم. يُرجى مراجعة الإجمالي الجديد ثم التأكيد.');
  };
  const now = Date.now();
  const phone2 = (input.phone2 ?? '').replace(/[\s-]/g, '').slice(0, 20);
  const base: Omit<Order, 'id'> = {
    number: makeOrderNumber(now), code: makeOrderCode(), uid, lines, subtotal, delivery,
    payment, status: 'new' as OrderStatus,
    hasPreorder: lines.some((l) => l.preorder), createdAt: now,
    cityId, deliveryFee: fee, total: orderTotal(subtotal, fee, discount), couponCode, discount,
    // التحويل لا يُعتبر مدفوعاً: بانتظار إثبات التحويل ثم مراجعة الإدارة
    paymentStatus: 'unpaid',
    transferRef, hasProof: false,
    history: [makeEvent('created', payment === 'bank' ? 'تم استلام الطلب — بانتظار إثبات التحويل' : 'تم استلام الطلب', { uid, name: input.actorName ?? delivery.name }, now)],
    ...(phone2 ? { phone2 } : {}),
  };
  const welcome: NotifInput = {
    uid, type: 'order', link: '', title: `تم استلام طلبك ${base.number}`,
    body: payment === 'bank' ? 'الخطوة التالية: أرفق صورة إيصال التحويل لنؤكد طلبك.' : 'سيتواصل معك فريقنا لتأكيد الطلب.',
  };

  if (!db) {
    const d = pdb();
    const dup = input.orderId ? d.orders.find((o) => o.id === input.orderId) : undefined;
    if (dup) return dup;
    const pc = couponCode ? d.coupons.find((c) => c.code === couponCode) ?? null : null;
    checkCoupon(pc);
    if (pc) pc.uses += 1;
    if (cityId) {
      const c = d.cities.find((x) => x.id === cityId);
      if (!c || !c.active) throw new CheckoutChanged('التوصيل إلى هذه المدينة متوقف مؤقتاً. يُرجى اختيار مدينة أخرى.');
      if (c.fee !== fee) throw new CheckoutChanged(`تغيّرت رسوم التوصيل إلى ${c.fee} د.ل. يُرجى مراجعة الإجمالي الجديد ثم التأكيد.`);
    }
    for (const l of lines) {
      const p = d.products.find((x) => x.id === l.productId);
      if (!p || !p.active) throw new CheckoutChanged(`«${l.name}» لم يعد متاحاً. يُرجى حذفه من طلبك ثم المتابعة.`);
      if (p.price !== l.price) throw new CheckoutChanged(`تغيّر سعر «${l.name}» وتم تحديثه في طلبك. يُرجى المراجعة ثم التأكيد.`);
      if (l.preorder) continue;
      const v = p.variants.find((x) => x.id === l.variantId);
      if (!v || v.stock < l.qty) throw new StockError(l, v?.stock ?? 0);
    }
    for (const l of lines) {
      if (l.preorder) continue;
      d.products.find((p) => p.id === l.productId)!.variants.find((x) => x.id === l.variantId)!.stock -= l.qty;
    }
    const order: Order = { id: input.orderId ?? `p${Date.now()}`, ...base };
    d.orders.unshift(order);
    sideWrites(null, null, { notify: { ...welcome, link: orderLink(order.id) } }, d);
    psave(d); return order;
  }

  const orderRef = input.orderId ? doc(db, 'orders', input.orderId) : doc(collection(db, 'orders'));
  let existing: Order | null = null;
  await runTransaction(db, async (tx) => {
    // ضغط متكرر على «تأكيد الطلب»: نرجع الطلب الموجود بدل إنشاء طلب جديد
    const prev = await tx.get(orderRef).catch(() => null);
    if (prev?.exists()) { existing = { id: prev.id, ...(prev.data() as Omit<Order, 'id'>) }; return; }
    // كل القراءات أولاً: المدينة، المنتجات (للتأكد من الأسعار)، المخزون
    if (cityId) {
      const c = await tx.get(doc(db!, 'cities', cityId));
      const cd = c.data() as Omit<City, 'id'> | undefined;
      if (!cd || !cd.active) throw new CheckoutChanged('التوصيل إلى هذه المدينة متوقف مؤقتاً. يُرجى اختيار مدينة أخرى.');
      if (cd.fee !== fee) throw new CheckoutChanged(`تغيّرت رسوم التوصيل إلى ${cd.fee} د.ل. يُرجى مراجعة الإجمالي الجديد ثم التأكيد.`);
      if (cd.name !== delivery.city) throw new CheckoutChanged('تغيّرت بيانات المدينة. يُرجى اختيارها مجدداً.');
    }
    const couponRef = couponCode ? doc(db!, 'coupons', couponCode) : null;
    const csnap = couponRef ? await tx.get(couponRef) : null;
    checkCoupon(csnap?.exists() ? (csnap.data() as Coupon) : null);
    const pids = [...new Set(lines.map((l) => l.productId))];
    const psnaps = await Promise.all(pids.map((id) => tx.get(doc(db!, 'products', id))));
    for (const l of lines) {
      const pd = psnaps[pids.indexOf(l.productId)].data() as Product | undefined;
      if (!pd || !pd.active) throw new CheckoutChanged(`«${l.name}» لم يعد متاحاً. يُرجى حذفه من طلبك ثم المتابعة.`);
      if (pd.price !== l.price) throw new CheckoutChanged(`تغيّر سعر «${l.name}» وتم تحديثه في طلبك. يُرجى المراجعة ثم التأكيد.`);
    }
    const stockLines = lines.filter((l) => !l.preorder);
    const refs = stockLines.map((l) => doc(db!, 'stock', stockId(l.productId, l.variantId)));
    const snaps = await Promise.all(refs.map((r) => tx.get(r)));
    snaps.forEach((s, i) => {
      const have = (s.data()?.qty as number) ?? 0;
      if (have < stockLines[i].qty) throw new StockError(stockLines[i], have);
    });
    snaps.forEach((s, i) => tx.update(refs[i], { qty: (s.data()!.qty as number) - stockLines[i].qty, lastOrder: orderRef.id }));
    if (couponRef && csnap) tx.update(couponRef, { uses: ((csnap.data()!.uses as number) ?? 0) + 1, lastOrder: orderRef.id });
    tx.set(orderRef, base);
  });
  if (existing) return existing;
  await setDoc(doc(collection(db, 'notifications')), notifData({ ...welcome, link: orderLink(orderRef.id) })).catch(() => {});
  return { id: orderRef.id, ...base };
}

/**
 * العميل يرفق صورة إثبات الحوالة (إجباري) ورقم الحوالة (اختياري). هذا لا يجعل الطلب مدفوعاً:
 * يصبح «قيد مراجعة التحويل» حتى تتحقق الإدارة من وصول المبلغ.
 */
export async function submitPayment(order: Order, transferRef: string, proof: string | null, actor: Actor): Promise<Partial<Order>> {
  const ref = transferRef.trim().slice(0, 64);
  if (!proof && !order.hasProof) throw new Error('يُرجى إرفاق صورة الإيصال لمراجعة التحويل');
  const ev = makeEvent('proof', ref ? `أرفق العميل إثبات التحويل (رقم الحوالة ${ref})` : 'أرفق العميل إثبات التحويل', actor);
  const patch: Partial<Order> = { transferRef: ref, hasProof: true, paymentStatus: 'pending_review' };
  if (!db) {
    const d = pdb(); const o = d.orders.find((x) => x.id === order.id);
    if (o) Object.assign(o, patch, { history: [...(o.history ?? []), ev] }); if (proof) d.proofs[order.id] = proof; psave(d);
    return { ...patch, history: [...(order.history ?? []), ev] };
  }
  const batch = writeBatch(db);
  if (proof) batch.set(doc(db, 'paymentProofs', order.id), { uid: order.uid, image: proof, createdAt: Date.now() });
  batch.update(doc(db, 'orders', order.id), { ...patch, history: arrayUnion(ev) });
  await batch.commit();
  return { ...patch, history: [...(order.history ?? []), ev] };
}

export async function getProof(orderId: string): Promise<string | null> {
  if (!db) return pdb().proofs[orderId] ?? null;
  const snap = await getDoc(doc(db, 'paymentProofs', orderId));
  return snap.exists() ? (snap.data().image as string) : null;
}

/** صلاحية التحويلات: قبول (تأكيد وصول المبلغ) أو رفض الإثبات مع السبب. يُسجَّل من أكّد ومتى. */
export async function reviewPayment(o: Order, paymentStatus: PaymentStatus, paymentNote: string, actor: Actor): Promise<Partial<Order>> {
  const note = paymentNote.trim().slice(0, 280);
  const paid = paymentStatus === 'paid';
  const text = paid ? `تم تأكيد وصول المبلغ (${actor.name || 'الإدارة'})` : paymentStatus === 'rejected' ? `رُفض إثبات التحويل${note ? `: ${note}` : ''}` : 'أُعيدت حالة الدفع للمراجعة';
  const ev = makeEvent('payment', text, actor);
  const patch: Partial<Order> = { paymentStatus, paymentNote: note };
  if (paid) Object.assign(patch, { paidAt: Date.now(), paidBy: actor.uid, paidByName: actor.name.slice(0, 80) });
  if (paid && o.status === 'new') patch.status = 'confirmed';
  const notify: NotifInput | null = o.uid && (paid || paymentStatus === 'rejected') ? {
    uid: o.uid, type: 'payment', link: orderLink(o.id),
    title: paid ? `تم تأكيد الدفع لطلبك ${o.number}` : `يلزم إعادة إرسال إيصال طلبك ${o.number}`,
    body: paid ? 'تم التحقق من وصول المبلغ، وسيبدأ تجهيز طلبك.' : note ? `${note}. يُرجى إرسال الإيصال الصحيح من صفحة الطلب.` : 'يُرجى مراجعة بيانات الحوالة وإعادة إرسال الإيصال من صفحة الطلب.',
  } : null;
  const audit: AuditInput = { action: paid ? 'تأكيد دفع' : paymentStatus === 'rejected' ? 'رفض إثبات تحويل' : 'تعديل حالة الدفع', target: `طلب ${o.number}`, details: note };
  if (!db) {
    const d = pdb(); const x = d.orders.find((y) => y.id === o.id);
    if (x) Object.assign(x, patch, { history: [...(x.history ?? []), ev] });
    sideWrites(null, actor, { notify, audit }, d); psave(d);
    return { ...patch, history: [...(o.history ?? []), ev] };
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'orders', o.id), { ...patch, history: arrayUnion(ev) });
  sideWrites(batch, actor, { notify, audit });
  await batch.commit();
  return { ...patch, history: [...(o.history ?? []), ev] };
}

/** تحديد سعر التوصيل لطلب (مثلاً «مدينة أخرى») — يُحفظ داخل الطلب */
export async function setOrderFee(o: Order, fee: number | null, actor: Actor): Promise<Partial<Order>> {
  const ev = makeEvent('fee', fee === null ? 'أُزيل سعر التوصيل' : `حُدِّد سعر التوصيل: ${formatPrice(fee)}`, actor);
  const patch: Partial<Order> = { deliveryFee: fee, total: orderTotal(o.subtotal, fee, o.discount ?? 0) };
  const notify: NotifInput | null = o.uid && fee !== null ? {
    uid: o.uid, type: 'order', link: orderLink(o.id), title: `تم تحديد رسوم التوصيل لطلبك ${o.number}`,
    body: `رسوم التوصيل ${formatPrice(fee)}، والإجمالي ${formatPrice(patch.total ?? 0)}.`,
  } : null;
  if (!db) {
    const d = pdb(); const x = d.orders.find((y) => y.id === o.id);
    if (x) Object.assign(x, patch, { history: [...(x.history ?? []), ev] }); sideWrites(null, actor, { notify }, d); psave(d);
    return { ...patch, history: [...(o.history ?? []), ev] };
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'orders', o.id), { ...patch, history: arrayUnion(ev) });
  sideWrites(batch, actor, { notify, audit: { action: 'تحديد سعر التوصيل', target: `طلب ${o.number}`, details: fee === null ? '' : formatPrice(fee) } });
  await batch.commit();
  return { ...patch, history: [...(o.history ?? []), ev] };
}

export async function myOrders(uid: string): Promise<Order[]> {
  if (!db) return pdb().orders.filter((o) => o.uid === uid);
  // الترتيب في المتصفح حتى لا نحتاج فهرساً مركّباً في Firestore
  const snap = await getDocs(query(collection(db, 'orders'), where('uid', '==', uid)));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) })).sort((a, b) => b.createdAt - a.createdAt);
}

export async function allOrders(): Promise<Order[]> {
  if (!db) return pdb().orders;
  const snap = await getDocs(query(collection(db, 'orders'), orderBy('createdAt', 'desc')));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }));
}

/** تغيير حالة الطلب يدوياً + السجل الزمني + إشعار العميل */
export async function setOrderStatus(o: Order, status: OrderStatus, actor: Actor): Promise<Partial<Order>> {
  if (status === 'cancelled') throw new Error('استخدم زر إلغاء الطلب');
  if (o.status === 'cancelled') throw new Error('لا يمكن تغيير حالة طلب ملغي');
  if (status === o.status) return {};
  const ev = makeEvent('status', `${STATUS_LABEL[o.status]} ← ${STATUS_LABEL[status]}`, actor);
  const patch: Partial<Order> = { status };
  const title = STATUS_NOTIF[status];
  const notify: NotifInput | null = o.uid && title ? { uid: o.uid, type: 'order', link: orderLink(o.id), title: `${title} — ${o.number}`, body: `الحالة الحالية لطلبك: ${STATUS_LABEL[status]}. افتح الطلب لعرض التفاصيل.` } : null;
  const audit: AuditInput = { action: 'تغيير حالة طلب', target: `طلب ${o.number}`, details: `${STATUS_LABEL[o.status]} ← ${STATUS_LABEL[status]}` };
  if (!db) {
    const d = pdb(); const x = d.orders.find((y) => y.id === o.id);
    if (x) Object.assign(x, patch, { history: [...(x.history ?? []), ev] }); sideWrites(null, actor, { notify, audit }, d); psave(d);
    return { ...patch, history: [...(o.history ?? []), ev] };
  }
  const batch = writeBatch(db);
  batch.update(doc(db, 'orders', o.id), { status, history: arrayUnion(ev) });
  sideWrites(batch, actor, { notify, audit });
  await batch.commit();
  return { ...patch, history: [...(o.history ?? []), ev] };
}

export async function getOrder(id: string): Promise<Order | null> {
  if (!db) return pdb().orders.find((o) => o.id === id) ?? null;
  const snap = await getDoc(doc(db, 'orders', id));
  return snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<Order, 'id'>) }) : null;
}

/** يجمع كميات الطلب لكل لون */
function orderQty(lines: CartLine[]): Map<string, number> {
  const qty = new Map<string, number>();
  for (const l of lines.filter((x) => !x.preorder)) qty.set(stockId(l.productId, l.variantId), (qty.get(stockId(l.productId, l.variantId)) ?? 0) + l.qty);
  return qty;
}
/** هل ما زالت كميات الطلب محجوزة (لم تُعد للمخزون)؟ */
const holdsStock = (o: Pick<Order, 'status' | 'restocked'>) => o.status !== 'cancelled' || o.restocked === false;

/**
 * إلغاء الطلب من الإدارة مع ذكر السبب، وإعادة الكميات للمخزون مرة واحدة فقط في معاملة واحدة.
 * يُستخدم أيضاً لإعادة مخزون طلب قديم ألغاه العميل (restocked=false) — بدون سبب.
 */
export async function cancelAndRestock(o: Order, reason: string, actor: Actor): Promise<Partial<Order>> {
  if (!holdsStock(o)) return {};
  const already = o.status === 'cancelled';
  const why = reason.trim().slice(0, 280);
  if (!already && why.length < 2) throw new Error('اكتب سبب الإلغاء');
  if (o.status === 'delivered') throw new Error('الطلب المستلم لا يُلغى');
  const ev = makeEvent('cancel', `أُلغي الطلب: ${why}`, actor);
  const patch: Partial<Order> = already
    ? { restocked: true }
    : { status: 'cancelled', restocked: true, cancelledBy: 'admin', cancelReason: why };
  const notify: NotifInput | null = !already && o.uid ? { uid: o.uid, type: 'order', link: orderLink(o.id), title: `تم إلغاء طلبك ${o.number}`, body: `${why}. لأي استفسار، تواصل معنا عبر واتساب.` } : null;
  const audit: AuditInput = already
    ? { action: 'إعادة مخزون طلب ملغي', target: `طلب ${o.number}`, details: '' }
    : { action: 'إلغاء طلب', target: `طلب ${o.number}`, details: why };
  if (!db) {
    const d = pdb(); const x = d.orders.find((y) => y.id === o.id);
    for (const [sid, q] of orderQty(o.lines)) {
      const [pid, vid] = sid.split('__'); const v = d.products.find((p) => p.id === pid)?.variants.find((y) => y.id === vid); if (v) v.stock += q;
    }
    if (x) Object.assign(x, patch, already ? {} : { history: [...(x.history ?? []), ev] });
    sideWrites(null, actor, { notify, audit }, d); psave(d);
    return already ? patch : { ...patch, history: [...(o.history ?? []), ev] };
  }
  await runTransaction(db, async (tx) => {
    const ref = doc(db!, 'orders', o.id);
    const cur = await tx.get(ref);
    const c = cur.data() as Order | undefined;
    if (!c) throw new Error('الطلب غير موجود');
    if (!holdsStock(c)) throw new Error('الطلب ملغي وأُعيد مخزونه من قبل');
    const qty = orderQty(c.lines);
    const ids = [...qty.keys()];
    const snaps = await Promise.all(ids.map((id) => tx.get(doc(db!, 'stock', id))));
    snaps.forEach((s, i) => { if (s.exists()) tx.update(s.ref, { qty: ((s.data().qty as number) ?? 0) + qty.get(ids[i])!, lastOrder: null }); });
    tx.update(ref, c.status === 'cancelled' ? { restocked: true } : { ...patch, history: arrayUnion(ev) });
  });
  const batch = writeBatch(db);
  sideWrites(batch, actor, { notify, audit });
  await batch.commit().catch(() => {});
  return already ? patch : { ...patch, history: [...(o.history ?? []), ev] };
}

/** حذف طلب نهائياً (مع إعادة كمياته للمخزون إن لم تُعد، وحذف صورة الإثبات) */
export async function deleteOrder(o: Order, actor: Actor): Promise<void> {
  const audit: AuditInput = { action: 'حذف طلب', target: `طلب ${o.number}`, details: `${o.delivery.name} · ${formatPrice(o.total ?? o.subtotal)}` };
  if (!db) {
    const d = pdb();
    if (holdsStock(o)) for (const [sid, q] of orderQty(o.lines)) {
      const [pid, vid] = sid.split('__'); const v = d.products.find((p) => p.id === pid)?.variants.find((y) => y.id === vid); if (v) v.stock += q;
    }
    d.orders = d.orders.filter((x) => x.id !== o.id); delete d.proofs[o.id];
    sideWrites(null, actor, { audit }, d); psave(d); return;
  }
  if (holdsStock(o)) {
    await runTransaction(db, async (tx) => {
      const ref = doc(db!, 'orders', o.id);
      const cur = await tx.get(ref);
      const c = cur.data() as Order | undefined;
      if (!c) return;
      const qty = holdsStock(c) ? orderQty(c.lines) : new Map<string, number>();
      const ids = [...qty.keys()];
      const snaps = await Promise.all(ids.map((id) => tx.get(doc(db!, 'stock', id))));
      snaps.forEach((s, i) => { if (s.exists()) tx.update(s.ref, { qty: ((s.data().qty as number) ?? 0) + qty.get(ids[i])!, lastOrder: null }); });
      tx.delete(ref);
    });
  } else await deleteDoc(doc(db, 'orders', o.id));
  if (o.hasProof) await deleteDoc(doc(db, 'paymentProofs', o.id)).catch(() => {});
  await logAudit(actor, audit);
}

/** متابعة مباشرة لطلبات العميل (صفحة «طلباتي» والتتبع) */
export function watchMyOrders(uid: string, cb: (orders: Order[]) => void, onError?: (e: unknown) => void): () => void {
  if (!db) {
    const tick = () => cb(pdb().orders.filter((o) => o.uid === uid)); tick();
    const t = window.setInterval(tick, 4000); return () => window.clearInterval(t);
  }
  return onSnapshot(query(collection(db, 'orders'), where('uid', '==', uid)),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) })).sort((a, b) => b.createdAt - a.createdAt)), onError);
}

/** متابعة مباشرة للطلبات (للموظف فما فوق). في وضع المعاينة: تحديث كل 4 ثوانٍ */
export function watchOrders(cb: (orders: Order[]) => void, onError?: (e: unknown) => void): () => void {
  if (!db) {
    const tick = () => cb(pdb().orders); tick();
    const t = window.setInterval(tick, 4000); return () => window.clearInterval(t);
  }
  return onSnapshot(query(collection(db, 'orders'), orderBy('createdAt', 'desc')),
    (snap) => cb(snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<Order, 'id'>) }))), onError);
}

/* ------------------------------------------------------------------ */
/* صور المنتجات: كل صورة مستند مستقل (productImages) ويُشار إليها بـ fs:ID  */
/* ------------------------------------------------------------------ */
export const IMG_REF = 'fs:';
const imageCache = new Map<string, Promise<string>>();

export async function uploadProductImage(dataUrl: string): Promise<string> {
  if (!db) { const d = pdb(); const id = newId('img'); d.images[id] = dataUrl; psave(d); return IMG_REF + id; }
  const ref = doc(collection(db, 'productImages'));
  await setDoc(ref, { data: dataUrl, createdAt: Date.now() });
  imageCache.set(ref.id, Promise.resolve(dataUrl));
  return IMG_REF + ref.id;
}

/** يحوّل مرجع الصورة إلى رابط قابل للعرض (مع ذاكرة مؤقتة) */
export function resolveImage(src: string): Promise<string> {
  if (!src.startsWith(IMG_REF)) return Promise.resolve(src);
  const id = src.slice(IMG_REF.length);
  let p = imageCache.get(id);
  if (!p) {
    p = !db ? Promise.resolve(pdb().images[id] ?? '')
      : getDoc(doc(db, 'productImages', id)).then((s) => (s.exists() ? (s.data().data as string) : ''));
    p.catch(() => imageCache.delete(id));
    imageCache.set(id, p);
  }
  return p;
}

export async function deleteProductImage(src: string): Promise<void> {
  if (!src.startsWith(IMG_REF)) return;
  const id = src.slice(IMG_REF.length); imageCache.delete(id);
  if (!db) { const d = pdb(); delete d.images[id]; psave(d); return; }
  await deleteDoc(doc(db, 'productImages', id));
}

/* ------------------------------------------------------------------ */
/* أكواد الخصم                                                          */
/* ------------------------------------------------------------------ */
export async function getCoupon(code: string): Promise<Coupon | null> {
  const c = normalizeCode(code); if (!c) return null;
  if (!db) return pdb().coupons.find((x) => x.code === c) ?? null;
  try { const s = await getDoc(doc(db, 'coupons', c)); return s.exists() ? (s.data() as Coupon) : null; } catch { return null; }
}

export async function listCoupons(): Promise<Coupon[]> {
  if (!db) return pdb().coupons;
  const snap = await getDocs(collection(db, 'coupons'));
  return snap.docs.map((d) => d.data() as Coupon);
}

export async function saveCoupon(c: Coupon): Promise<void> {
  const code = normalizeCode(c.code);
  const data: Coupon = { ...c, code };
  if (!db) { const d = pdb(); const i = d.coupons.findIndex((x) => x.code === code); if (i === -1) d.coupons.push(data); else d.coupons[i] = data; psave(d); return; }
  await setDoc(doc(db, 'coupons', code), data);
}

export async function deleteCoupon(code: string): Promise<void> {
  if (!db) { const d = pdb(); d.coupons = d.coupons.filter((x) => x.code !== code); psave(d); return; }
  await deleteDoc(doc(db, 'coupons', code));
}

/* ------------------------------------------------------------------ */
/* المفضّلة و«نبّهني لما يتوفر»                                         */
/* ------------------------------------------------------------------ */
export async function getFavorites(uid: string): Promise<string[]> {
  if (!db) return pdb().favorites[uid] ?? [];
  try { const s = await getDoc(doc(db, 'favorites', uid)); return s.exists() ? ((s.data().ids as string[]) ?? []) : []; } catch { return []; }
}

export async function saveFavorites(uid: string, ids: string[]): Promise<void> {
  const clean = [...new Set(ids)].slice(0, 200);
  if (!db) { const d = pdb(); d.favorites[uid] = clean; psave(d); return; }
  await setDoc(doc(db, 'favorites', uid), { ids: clean });
}

export const alertId = (uid: string, productId: string, variantId: string) => `${uid}__${productId}__${variantId}`;

export async function addStockAlert(a: Omit<StockAlert, 'id'>): Promise<void> {
  const id = alertId(a.uid, a.productId, a.variantId);
  if (!db) { const d = pdb(); d.alerts = [...d.alerts.filter((x) => x.id !== id), { id, ...a }]; psave(d); return; }
  await setDoc(doc(db, 'stockAlerts', id), a);
}

export async function removeStockAlert(id: string): Promise<void> {
  if (!db) { const d = pdb(); d.alerts = d.alerts.filter((x) => x.id !== id); psave(d); return; }
  await deleteDoc(doc(db, 'stockAlerts', id));
}

export async function myStockAlerts(uid: string): Promise<StockAlert[]> {
  if (!db) return pdb().alerts.filter((a) => a.uid === uid);
  const snap = await getDocs(query(collection(db, 'stockAlerts'), where('uid', '==', uid)));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StockAlert, 'id'>) }));
}

export async function listStockAlerts(): Promise<StockAlert[]> {
  if (!db) return pdb().alerts;
  const snap = await getDocs(collection(db, 'stockAlerts'));
  return snap.docs.map((d) => ({ id: d.id, ...(d.data() as Omit<StockAlert, 'id'>) })).sort((a, b) => a.createdAt - b.createdAt);
}

/* ------------------------------------------------------------------ */
/* الحسابات والصلاحيات                                                  */
/* ------------------------------------------------------------------ */
export function onUser(cb: (u: UserProfile | null) => void): () => void {
  if (!auth || !db) {
    authListeners.add(cb); cb(pme());
    return () => { authListeners.delete(cb); };
  }
  const load = async (u: import('firebase/auth').User | null) => {
    if (!u) return cb(null);
    const snap = await getDoc(doc(db!, 'users', u.uid)).catch(() => null);
    const data = snap?.exists() ? (snap.data() as Partial<UserProfile>) : undefined;
    // إن لم يوجد ملف المستخدم، تطلب الواجهة إكمال البيانات (الاسم والهاتف والمدينة) قبل إنشائه
    cb({
      uid: u.uid, email: u.email ?? '', name: data?.name ?? u.displayName ?? '', phone: data?.phone || undefined,
      phone2: data?.phone2 || undefined, city: data?.city || undefined, cityId: data?.cityId ?? null,
      role: (data?.role as Role) ?? 'customer', perms: data?.perms, addresses: data?.addresses ?? [], defaultAddress: data?.defaultAddress ?? '',
      banned: data?.banned === true, createdAt: data?.createdAt, hasProfile: !!data,
    });
  };
  const unsub = onAuthStateChanged(auth, load);
  const reload = () => load(auth!.currentUser);
  profileReloaders.add(reload);
  return () => { unsub(); profileReloaders.delete(reload); };
}

const profileReloaders = new Set<() => Promise<void>>();
/** يعيد قراءة ملف المستخدم الحالي بعد تعديله */
export async function refreshUser(): Promise<void> {
  if (!db) { pnotify(); return; }
  await Promise.all([...profileReloaders].map((f) => f()));
}

/** هل ينقص ملف المستخدم بيانات إجبارية؟ */
export function profileIncomplete(u: UserProfile): boolean {
  return u.hasProfile === false || !u.phone || !u.city;
}

export interface ProfileInput { name: string; phone: string; phone2?: string; city: string; cityId: string | null }

/** إنشاء ملف المستخدم إن لم يوجد، أو تحديث بياناته (لا يمس الدور أبداً) */
export async function saveProfile(u: UserProfile, p: ProfileInput): Promise<void> {
  const data = { name: p.name.trim(), phone: p.phone.replace(/[\s-]/g, ''), phone2: (p.phone2 ?? '').replace(/[\s-]/g, ''), city: p.city.trim(), cityId: p.cityId };
  if (!db) {
    const d = pdb(); const x = d.users.find((y) => y.uid === u.uid);
    if (x) Object.assign(x, data); psave(d); pnotify(); return;
  }
  if (u.hasProfile === false) await setDoc(doc(db, 'users', u.uid), { email: u.email, ...data, role: 'customer', createdAt: Date.now() });
  else await updateDoc(doc(db, 'users', u.uid), data);
  await refreshUser();
}

/** حفظ عناوين التوصيل (حتى 10) والعنوان الافتراضي */
export async function saveAddresses(u: UserProfile, addresses: Address[], defaultAddress: string): Promise<void> {
  const clean = addresses.slice(0, 10).map((a) => ({
    id: a.id, label: a.label.trim().slice(0, 40), name: a.name.trim().slice(0, 80), phone: a.phone.replace(/[\s-]/g, '').slice(0, 20),
    cityId: a.cityId, city: a.city.trim().slice(0, 60), address: a.address.trim().slice(0, 500), notes: a.notes.trim().slice(0, 300),
  }));
  const def = clean.some((a) => a.id === defaultAddress) ? defaultAddress : (clean[0]?.id ?? '');
  if (!db) { const d = pdb(); const x = d.users.find((y) => y.uid === u.uid); if (x) Object.assign(x, { addresses: clean, defaultAddress: def }); psave(d); pnotify(); return; }
  await updateDoc(doc(db, 'users', u.uid), { addresses: clean, defaultAddress: def });
  await refreshUser();
}

/** تغيير كلمة المرور (يتطلب كلمة المرور الحالية) */
export async function changePassword(current: string, next: string): Promise<void> {
  if (next.length < 6) throw new Error('كلمة المرور الجديدة قصيرة، يجب ألا تقل عن 6 أحرف');
  if (!auth) return;
  const u = auth.currentUser;
  if (!u?.email) throw new Error('يُرجى تسجيل الدخول أولاً');
  await reauthenticateWithCredential(u, EmailAuthProvider.credential(u.email, current));
  await updatePassword(u, next);
}

export async function signIn(email: string, password: string): Promise<void> {
  if (!auth) {
    const d = pdb(); const u = d.users.find((x) => x.email === email.trim().toLowerCase());
    if (!u) throw new Error('لا يوجد حساب بهذا البريد الإلكتروني. تحقق منه أو أنشئ حساباً جديداً.');
    d.me = u.uid; psave(d); pnotify(); return;
  }
  await signInWithEmailAndPassword(auth, email.trim(), password);
}

export interface SignUpInput { name: string; email: string; password: string; phone: string; city: string; cityId: string | null }

export async function signUp(f: SignUpInput): Promise<void> {
  const profile = { name: f.name.trim(), phone: f.phone.replace(/[\s-]/g, ''), city: f.city.trim(), cityId: f.cityId };
  if (!auth || !db) {
    const d = pdb(); const e = f.email.trim().toLowerCase();
    if (d.users.some((x) => x.email === e)) throw new Error('هذا البريد الإلكتروني مسجّل مسبقاً. يُرجى تسجيل الدخول.');
    // في وضع المعاينة فقط: أول حساب يُنشأ يكون «المالك» لتجربة لوحة الإدارة
    const role: Role = d.users.length === 0 ? 'owner' : 'customer';
    const u: UserProfile = { uid: `u${Date.now()}`, email: e, ...profile, role, hasProfile: true, createdAt: Date.now() };
    d.users.push(u); d.me = u.uid; psave(d); pnotify(); return;
  }
  const cred = await createUserWithEmailAndPassword(auth, f.email.trim(), f.password);
  await updateProfile(cred.user, { displayName: profile.name });
  // قواعد الأمان تسمح فقط بإنشاء ملف بدور customer ومع الحقول الإجبارية
  await setDoc(doc(db, 'users', cred.user.uid), { email: f.email.trim(), ...profile, role: 'customer', createdAt: Date.now() });
  // مستمع الحساب قد يكون قرأ الملف قبل إنشائه: نعيد القراءة
  await refreshUser();
}

export async function resetPassword(email: string): Promise<void> {
  if (!auth) return;
  await sendPasswordResetEmail(auth, email.trim());
}

export async function signOut(): Promise<void> {
  if (!auth) { const d = pdb(); d.me = null; psave(d); pnotify(); return; }
  await fbSignOut(auth);
}

export async function listUsers(): Promise<UserProfile[]> {
  if (!db) return pdb().users;
  const snap = await getDocs(collection(db, 'users'));
  return snap.docs.map((d) => ({ uid: d.id, ...(d.data() as Omit<UserProfile, 'uid'>) }));
}

/** للمالك فقط: دور المستخدم وصلاحياته (null = صلاحيات الدور الافتراضية) */
export async function setTeam(target: UserProfile, role: Role, perms: Perm[] | null, actor: Actor): Promise<void> {
  if (role === 'owner') throw new Error('لا يمكن تعيين مالك آخر');
  const data: Record<string, unknown> = { role, perms: role === 'customer' ? [] : (perms ?? []) };
  const audit: AuditInput = { action: 'تعديل صلاحيات', target: target.email || target.name, details: `${role}${perms ? ` · ${perms.join('، ')}` : ''}` };
  if (!db) { const d = pdb(); const u = d.users.find((x) => x.uid === target.uid); if (u) Object.assign(u, data); sideWrites(null, actor, { audit }, d); psave(d); pnotify(); return; }
  const batch = writeBatch(db);
  batch.update(doc(db, 'users', target.uid), data);
  sideWrites(batch, actor, { audit });
  await batch.commit();
}

export function authErrorMessage(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  if (code.includes('network-request-failed') || code.includes('unavailable')) return 'تعذّر الاتصال بالإنترنت. تحقق من الاتصال ثم أعد المحاولة.';
  if (code.includes('requires-recent-login')) return 'لحماية حسابك، يُرجى تسجيل الخروج ثم الدخول مجدداً وإعادة المحاولة.';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'البريد الإلكتروني أو كلمة المرور غير صحيحة. تحقق منهما ثم أعد المحاولة.';
  if (code.includes('email-already-in-use')) return 'هذا البريد الإلكتروني مسجّل مسبقاً. يُرجى تسجيل الدخول.';
  if (code.includes('weak-password')) return 'كلمة المرور قصيرة، يجب ألا تقل عن 6 أحرف';
  if (code.includes('invalid-email')) return 'صيغة البريد الإلكتروني غير صحيحة. تحقق منه ثم أعد المحاولة.';
  if (code.includes('too-many-requests')) return 'تم تجاوز عدد المحاولات المسموح. يُرجى الانتظار دقيقة ثم إعادة المحاولة.';
  if (code.includes('permission-denied')) return 'ليست لديك صلاحية لتنفيذ هذا الإجراء';
  return (e as Error)?.message || 'حدث خطأ غير متوقع. يُرجى إعادة المحاولة.';
}

export { isConfigured };
