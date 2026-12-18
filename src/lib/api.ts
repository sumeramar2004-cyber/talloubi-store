import {
  collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, orderBy, query, runTransaction, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import {
  createUserWithEmailAndPassword, onAuthStateChanged, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut as fbSignOut, updateProfile,
} from 'firebase/auth';
import { auth, db, isConfigured } from './firebase';
import { PREVIEW_CATEGORIES, PREVIEW_PRODUCTS } from './seed';
import { cartSubtotal, couponDiscount, makeOrderNumber, mergeSettings, normalizeCode, orderTotal } from './logic';
import type {
  BankDetails, CartLine, Category, City, Coupon, DeliveryInfo, HomeAd, Order, OrderStatus, PaymentMethod, PaymentStatus,
  Product, Role, StockAlert, StoreSettings, UserProfile,
} from './types';

export class StockError extends Error {
  constructor(public line: CartLine, public available: number) {
    super(`الكمية المتوفرة من «${line.name} - ${line.variantName}» هي ${available} فقط`);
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
}
function pdb(): PreviewDb {
  const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LS) : null;
  // لا بيانات افتراضية للمدن أو الإعلانات أو البنك: تُضاف من لوحة الإدارة فقط
  const empty: PreviewDb = { categories: PREVIEW_CATEGORIES, products: PREVIEW_PRODUCTS, orders: [], users: [], me: null, cities: [], ads: [], settings: null, bank: null, proofs: {}, images: {}, coupons: [], favorites: {}, alerts: [] };
  if (raw) try { return { ...empty, ...(JSON.parse(raw) as Partial<PreviewDb>) }; } catch { /* يعاد الإنشاء */ }
  return empty;
}
function psave(d: PreviewDb) { localStorage.setItem(LS, JSON.stringify(d)); }
const newId = (p: string) => `${p}${Date.now().toString(36)}${Math.floor(Math.random() * 1e4)}`;
const authListeners = new Set<(u: UserProfile | null) => void>();
function pme(d = pdb()) { return d.users.find((u) => u.uid === d.me) ?? null; }
function pnotify() { const u = pme(); authListeners.forEach((f) => f(u)); }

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
}

export async function placeOrder(input: PlaceOrderInput): Promise<Order> {
  const { lines, delivery, uid, cityId, deliveryFee, payment } = input;
  if (!lines.length) throw new Error('السلة فارغة');
  if (!uid) throw new Error('سجّل دخولك أولاً لإتمام الطلب');
  const transferRef = payment === 'bank' ? input.transferRef.trim().slice(0, 64) : '';
  const subtotal = cartSubtotal(lines);
  const fee = cityId ? deliveryFee : null;
  const couponCode = normalizeCode(input.couponCode ?? '');
  const discount = couponCode ? (input.discount ?? 0) : 0;
  const checkCoupon = (c: Coupon | null) => {
    if (!couponCode) return;
    const r = couponDiscount(c, subtotal);
    if (r.error) throw new CheckoutChanged(r.error);
    if (r.discount !== discount) throw new CheckoutChanged('تغيّرت قيمة الخصم، راجع الإجمالي ثم أكّد الطلب');
  };
  const base: Omit<Order, 'id'> = {
    number: makeOrderNumber(), uid, lines, subtotal, delivery,
    payment, status: 'new' as OrderStatus,
    hasPreorder: lines.some((l) => l.preorder), createdAt: Date.now(),
    cityId, deliveryFee: fee, total: orderTotal(subtotal, fee, discount), couponCode, discount,
    paymentStatus: payment === 'bank' && transferRef ? 'pending_review' : 'unpaid',
    transferRef, hasProof: false,
  };

  if (!db) {
    const d = pdb();
    const pc = couponCode ? d.coupons.find((c) => c.code === couponCode) ?? null : null;
    checkCoupon(pc);
    if (pc) pc.uses += 1;
    if (cityId) {
      const c = d.cities.find((x) => x.id === cityId);
      if (!c || !c.active) throw new CheckoutChanged('هذه المدينة لم تعد متاحة للتوصيل، اختر مدينة أخرى');
      if (c.fee !== fee) throw new CheckoutChanged(`تغيّر سعر التوصيل إلى ${c.fee} د.ل، راجع الإجمالي ثم أكّد الطلب`);
    }
    for (const l of lines) {
      const p = d.products.find((x) => x.id === l.productId);
      if (!p || !p.active) throw new CheckoutChanged(`«${l.name}» لم يعد متوفراً، احذفه من السلة`);
      if (p.price !== l.price) throw new CheckoutChanged(`تغيّر سعر «${l.name}»، راجع سلتك`);
      if (l.preorder) continue;
      const v = p.variants.find((x) => x.id === l.variantId);
      if (!v || v.stock < l.qty) throw new StockError(l, v?.stock ?? 0);
    }
    for (const l of lines) {
      if (l.preorder) continue;
      d.products.find((p) => p.id === l.productId)!.variants.find((x) => x.id === l.variantId)!.stock -= l.qty;
    }
    const order: Order = { id: `p${Date.now()}`, ...base };
    d.orders.unshift(order); psave(d); return order;
  }

  const orderRef = doc(collection(db, 'orders'));
  await runTransaction(db, async (tx) => {
    // كل القراءات أولاً: المدينة، المنتجات (للتأكد من الأسعار)، المخزون
    if (cityId) {
      const c = await tx.get(doc(db!, 'cities', cityId));
      const cd = c.data() as Omit<City, 'id'> | undefined;
      if (!cd || !cd.active) throw new CheckoutChanged('هذه المدينة لم تعد متاحة للتوصيل، اختر مدينة أخرى');
      if (cd.fee !== fee) throw new CheckoutChanged(`تغيّر سعر التوصيل إلى ${cd.fee} د.ل، راجع الإجمالي ثم أكّد الطلب`);
      if (cd.name !== delivery.city) throw new CheckoutChanged('تغيّرت بيانات المدينة، أعد اختيارها');
    }
    const couponRef = couponCode ? doc(db!, 'coupons', couponCode) : null;
    const csnap = couponRef ? await tx.get(couponRef) : null;
    checkCoupon(csnap?.exists() ? (csnap.data() as Coupon) : null);
    const pids = [...new Set(lines.map((l) => l.productId))];
    const psnaps = await Promise.all(pids.map((id) => tx.get(doc(db!, 'products', id))));
    for (const l of lines) {
      const pd = psnaps[pids.indexOf(l.productId)].data() as Product | undefined;
      if (!pd || !pd.active) throw new CheckoutChanged(`«${l.name}» لم يعد متوفراً، احذفه من السلة`);
      if (pd.price !== l.price) throw new CheckoutChanged(`تغيّر سعر «${l.name}»، راجع سلتك`);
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
  return { id: orderRef.id, ...base };
}

/**
 * العميل يرسل رقم الحوالة و/أو صورة الإثبات. هذا لا يجعل الطلب مدفوعاً:
 * يصبح «قيد المراجعة» حتى تتحقق الإدارة.
 */
export async function submitPayment(order: Order, transferRef: string, proof: string | null): Promise<Partial<Order>> {
  const ref = transferRef.trim().slice(0, 64);
  if (!ref && !proof && !order.hasProof) throw new Error('اكتب رقم الحوالة أو أرفق صورة الإثبات');
  const patch = { transferRef: ref, hasProof: !!proof || !!order.hasProof, paymentStatus: 'pending_review' as PaymentStatus };
  if (!db) {
    const d = pdb(); const o = d.orders.find((x) => x.id === order.id);
    if (o) Object.assign(o, patch); if (proof) d.proofs[order.id] = proof; psave(d); return patch;
  }
  const batch = writeBatch(db);
  if (proof) batch.set(doc(db, 'paymentProofs', order.id), { uid: order.uid, image: proof, createdAt: Date.now() });
  batch.update(doc(db, 'orders', order.id), patch);
  await batch.commit();
  return patch;
}

export async function getProof(orderId: string): Promise<string | null> {
  if (!db) return pdb().proofs[orderId] ?? null;
  const snap = await getDoc(doc(db, 'paymentProofs', orderId));
  return snap.exists() ? (snap.data().image as string) : null;
}

/** للمدير فما فوق: قبول أو رفض الدفع */
export async function reviewPayment(orderId: string, paymentStatus: PaymentStatus, paymentNote: string): Promise<void> {
  const patch = { paymentStatus, paymentNote: paymentNote.trim().slice(0, 280) };
  if (!db) { const d = pdb(); const o = d.orders.find((x) => x.id === orderId); if (o) Object.assign(o, patch); psave(d); return; }
  await updateDoc(doc(db, 'orders', orderId), patch);
}

/** للمدير فما فوق: تحديد سعر التوصيل لطلب (مثلاً «مدينة أخرى») — يُحفظ داخل الطلب */
export async function setOrderFee(o: Order, fee: number | null): Promise<Partial<Order>> {
  const patch = { deliveryFee: fee, total: orderTotal(o.subtotal, fee, o.discount ?? 0) };
  if (!db) { const d = pdb(); const x = d.orders.find((y) => y.id === o.id); if (x) Object.assign(x, patch); psave(d); return patch; }
  await updateDoc(doc(db, 'orders', o.id), patch);
  return patch;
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

export async function setOrderStatus(id: string, status: OrderStatus): Promise<void> {
  if (status === 'cancelled') throw new Error('استخدم زر إلغاء الطلب');
  if (!db) { const d = pdb(); const o = d.orders.find((x) => x.id === id); if (o) o.status = status; psave(d); return; }
  await updateDoc(doc(db, 'orders', id), { status });
}

export async function getOrder(id: string): Promise<Order | null> {
  if (!db) return pdb().orders.find((o) => o.id === id) ?? null;
  const snap = await getDoc(doc(db, 'orders', id));
  return snap.exists() ? ({ id: snap.id, ...(snap.data() as Omit<Order, 'id'>) }) : null;
}

/**
 * الموظف فما فوق: إلغاء الطلب وإعادة الكميات للمخزون في معاملة واحدة.
 * يُستخدم أيضاً لإعادة مخزون طلب ألغاه العميل (restocked=false).
 */
export async function cancelAndRestock(o: Order): Promise<Partial<Order>> {
  if (o.status === 'cancelled' && o.restocked !== false) return {};
  const patch: Partial<Order> = { status: 'cancelled', restocked: true, cancelledBy: o.cancelledBy ?? 'admin' };
  const stockLines = o.lines.filter((l) => !l.preorder);
  if (!db) {
    const d = pdb(); const x = d.orders.find((y) => y.id === o.id);
    for (const l of stockLines) { const v = d.products.find((p) => p.id === l.productId)?.variants.find((y) => y.id === l.variantId); if (v) v.stock += l.qty; }
    if (x) Object.assign(x, patch); psave(d); return patch;
  }
  await runTransaction(db, async (tx) => {
    const ref = doc(db!, 'orders', o.id);
    const cur = await tx.get(ref);
    const c = cur.data() as Order | undefined;
    if (!c) throw new Error('الطلب غير موجود');
    if (c.status === 'cancelled' && c.restocked !== false) throw new Error('الطلب ملغي وأُعيد مخزونه من قبل');
    // نجمع الكميات لكل لون، ثم نقرأ ونحدّث
    const qty = new Map<string, number>();
    for (const l of c.lines.filter((x) => !x.preorder)) qty.set(stockId(l.productId, l.variantId), (qty.get(stockId(l.productId, l.variantId)) ?? 0) + l.qty);
    const ids = [...qty.keys()];
    const snaps = await Promise.all(ids.map((id) => tx.get(doc(db!, 'stock', id))));
    snaps.forEach((s, i) => { if (s.exists()) tx.update(s.ref, { qty: ((s.data().qty as number) ?? 0) + qty.get(ids[i])!, lastOrder: null }); });
    tx.update(ref, { status: 'cancelled', restocked: true, cancelledBy: c.cancelledBy ?? 'admin' });
  });
  return patch;
}

/** العميل يلغي طلبه قبل التأكيد. إعادة المخزون تتم تلقائياً عند فتح الإدارة للوحة الطلبات. */
export async function customerCancel(o: Order): Promise<Partial<Order>> {
  const patch: Partial<Order> = { status: 'cancelled', restocked: false, cancelledBy: 'customer' };
  if (!db) { return cancelAndRestock({ ...o, cancelledBy: 'customer' }); }
  await updateDoc(doc(db, 'orders', o.id), patch);
  return patch;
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
      city: data?.city || undefined, cityId: data?.cityId ?? null, role: (data?.role as Role) ?? 'customer', hasProfile: !!data,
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

export interface ProfileInput { name: string; phone: string; city: string; cityId: string | null }

/** إنشاء ملف المستخدم إن لم يوجد، أو تحديث بياناته (لا يمس الدور أبداً) */
export async function saveProfile(u: UserProfile, p: ProfileInput): Promise<void> {
  const data = { name: p.name.trim(), phone: p.phone.replace(/[\s-]/g, ''), city: p.city.trim(), cityId: p.cityId };
  if (!db) {
    const d = pdb(); const x = d.users.find((y) => y.uid === u.uid);
    if (x) Object.assign(x, data); psave(d); pnotify(); return;
  }
  if (u.hasProfile === false) await setDoc(doc(db, 'users', u.uid), { email: u.email, ...data, role: 'customer' });
  else await updateDoc(doc(db, 'users', u.uid), data);
  await refreshUser();
}

export async function signIn(email: string, password: string): Promise<void> {
  if (!auth) {
    const d = pdb(); const u = d.users.find((x) => x.email === email.trim().toLowerCase());
    if (!u) throw new Error('لا يوجد حساب بهذا البريد');
    d.me = u.uid; psave(d); pnotify(); return;
  }
  await signInWithEmailAndPassword(auth, email.trim(), password);
}

export interface SignUpInput { name: string; email: string; password: string; phone: string; city: string; cityId: string | null }

export async function signUp(f: SignUpInput): Promise<void> {
  const profile = { name: f.name.trim(), phone: f.phone.replace(/[\s-]/g, ''), city: f.city.trim(), cityId: f.cityId };
  if (!auth || !db) {
    const d = pdb(); const e = f.email.trim().toLowerCase();
    if (d.users.some((x) => x.email === e)) throw new Error('البريد مستخدم من قبل');
    // في وضع المعاينة فقط: أول حساب يُنشأ يكون «المالك» لتجربة لوحة الإدارة
    const role: Role = d.users.length === 0 ? 'owner' : 'customer';
    const u: UserProfile = { uid: `u${Date.now()}`, email: e, ...profile, role, hasProfile: true };
    d.users.push(u); d.me = u.uid; psave(d); pnotify(); return;
  }
  const cred = await createUserWithEmailAndPassword(auth, f.email.trim(), f.password);
  await updateProfile(cred.user, { displayName: profile.name });
  // قواعد الأمان تسمح فقط بإنشاء ملف بدور customer ومع الحقول الإجبارية
  await setDoc(doc(db, 'users', cred.user.uid), { email: f.email.trim(), ...profile, role: 'customer' });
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

export async function setRole(uid: string, role: Role): Promise<void> {
  if (!db) { const d = pdb(); const u = d.users.find((x) => x.uid === uid); if (u) u.role = role; psave(d); pnotify(); return; }
  await updateDoc(doc(db, 'users', uid), { role });
}

export function authErrorMessage(e: unknown): string {
  const code = (e as { code?: string })?.code ?? '';
  if (code.includes('invalid-credential') || code.includes('wrong-password') || code.includes('user-not-found')) return 'البريد أو كلمة المرور غير صحيحة';
  if (code.includes('email-already-in-use')) return 'البريد مستخدم من قبل';
  if (code.includes('weak-password')) return 'كلمة المرور قصيرة (6 أحرف على الأقل)';
  if (code.includes('invalid-email')) return 'البريد الإلكتروني غير صحيح';
  if (code.includes('too-many-requests')) return 'محاولات كثيرة، حاول بعد قليل';
  if (code.includes('permission-denied')) return 'ليست لديك صلاحية لهذه العملية';
  return (e as Error)?.message || 'حدث خطأ، حاول مرة أخرى';
}

export { isConfigured };
