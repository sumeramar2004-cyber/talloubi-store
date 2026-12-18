import {
  collection, doc, getDoc, getDocs, orderBy, query, runTransaction, setDoc, updateDoc, where,
} from 'firebase/firestore';
import {
  createUserWithEmailAndPassword, onAuthStateChanged, sendPasswordResetEmail,
  signInWithEmailAndPassword, signOut as fbSignOut, updateProfile,
} from 'firebase/auth';
import { auth, db, isConfigured } from './firebase';
import { PREVIEW_CATEGORIES, PREVIEW_PRODUCTS } from './seed';
import { cartSubtotal, makeOrderNumber } from './logic';
import type { CartLine, Category, DeliveryInfo, Order, OrderStatus, Product, Role, UserProfile } from './types';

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
interface PreviewDb { categories: Category[]; products: Product[]; orders: Order[]; users: UserProfile[]; me: string | null }
function pdb(): PreviewDb {
  const raw = typeof localStorage !== 'undefined' ? localStorage.getItem(LS) : null;
  if (raw) try { return JSON.parse(raw) as PreviewDb; } catch { /* يعاد الإنشاء */ }
  return { categories: PREVIEW_CATEGORIES, products: PREVIEW_PRODUCTS, orders: [], users: [], me: null };
}
function psave(d: PreviewDb) { localStorage.setItem(LS, JSON.stringify(d)); }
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
/* الطلبات — الدفع عند الاستلام                                           */
/* ------------------------------------------------------------------ */
export async function placeOrder(lines: CartLine[], delivery: DeliveryInfo, uid: string | null): Promise<Order> {
  if (!lines.length) throw new Error('السلة فارغة');
  const base = {
    number: makeOrderNumber(), uid, lines, subtotal: cartSubtotal(lines), delivery,
    payment: 'cod' as const, status: 'new' as OrderStatus,
    hasPreorder: lines.some((l) => l.preorder), createdAt: Date.now(),
  };

  if (!db) {
    const d = pdb();
    for (const l of lines) {
      if (l.preorder) continue;
      const v = d.products.find((p) => p.id === l.productId)?.variants.find((x) => x.id === l.variantId);
      if (!v || v.stock < l.qty) throw new StockError(l, v?.stock ?? 0);
    }
    for (const l of lines) {
      if (l.preorder) continue;
      const v = d.products.find((p) => p.id === l.productId)!.variants.find((x) => x.id === l.variantId)!;
      v.stock -= l.qty;
    }
    const order: Order = { id: `p${Date.now()}`, ...base };
    d.orders.unshift(order); psave(d); return order;
  }

  const orderRef = doc(collection(db, 'orders'));
  await runTransaction(db, async (tx) => {
    const stockLines = lines.filter((l) => !l.preorder);
    const refs = stockLines.map((l) => doc(db!, 'stock', stockId(l.productId, l.variantId)));
    const snaps = await Promise.all(refs.map((r) => tx.get(r)));
    snaps.forEach((s, i) => {
      const have = (s.data()?.qty as number) ?? 0;
      if (have < stockLines[i].qty) throw new StockError(stockLines[i], have);
    });
    snaps.forEach((s, i) => tx.update(refs[i], { qty: (s.data()!.qty as number) - stockLines[i].qty, lastOrder: orderRef.id }));
    tx.set(orderRef, base);
  });
  return { id: orderRef.id, ...base };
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
  if (!db) { const d = pdb(); const o = d.orders.find((x) => x.id === id); if (o) o.status = status; psave(d); return; }
  await updateDoc(doc(db, 'orders', id), { status });
}

/* ------------------------------------------------------------------ */
/* الحسابات والصلاحيات                                                  */
/* ------------------------------------------------------------------ */
export function onUser(cb: (u: UserProfile | null) => void): () => void {
  if (!auth || !db) {
    authListeners.add(cb); cb(pme());
    return () => { authListeners.delete(cb); };
  }
  return onAuthStateChanged(auth, async (u) => {
    if (!u) return cb(null);
    const ref = doc(db!, 'users', u.uid);
    let snap = await getDoc(ref).catch(() => null);
    if (snap && !snap.exists()) {
      // ملف المستخدم ناقص (مثلاً تعذّر إنشاؤه عند التسجيل): ننشئه الآن بدور عميل
      await setDoc(ref, { email: u.email ?? '', name: u.displayName ?? '', phone: '', role: 'customer' }).catch(() => undefined);
      snap = await getDoc(ref).catch(() => null);
    }
    const data = snap?.data() as Partial<UserProfile> | undefined;
    cb({ uid: u.uid, email: u.email ?? '', name: data?.name ?? u.displayName ?? '', phone: data?.phone, role: (data?.role as Role) ?? 'customer' });
  });
}

export async function signIn(email: string, password: string): Promise<void> {
  if (!auth) {
    const d = pdb(); const u = d.users.find((x) => x.email === email.trim().toLowerCase());
    if (!u) throw new Error('لا يوجد حساب بهذا البريد');
    d.me = u.uid; psave(d); pnotify(); return;
  }
  await signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function signUp(name: string, email: string, password: string, phone?: string): Promise<void> {
  if (!auth || !db) {
    const d = pdb(); const e = email.trim().toLowerCase();
    if (d.users.some((x) => x.email === e)) throw new Error('البريد مستخدم من قبل');
    // في وضع المعاينة فقط: أول حساب يُنشأ يكون «المالك» لتجربة لوحة الإدارة
    const role: Role = d.users.length === 0 ? 'owner' : 'customer';
    const u: UserProfile = { uid: `u${Date.now()}`, email: e, name, phone, role };
    d.users.push(u); d.me = u.uid; psave(d); pnotify(); return;
  }
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  await updateProfile(cred.user, { displayName: name });
  // قواعد الأمان تسمح فقط بإنشاء ملف بدور customer
  await setDoc(doc(db, 'users', cred.user.uid), { email: email.trim(), name, phone: phone ?? '', role: 'customer' });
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
