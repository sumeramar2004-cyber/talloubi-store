/**
 * الإشعارات، الإشعارات التسويقية، التقييمات، العملاء، سجل النشاط، حذف المنتجات، والنسخ الاحتياطي.
 */
import {
  collection, deleteDoc, doc, getDoc, getDocs, onSnapshot, query, setDoc, updateDoc, where, writeBatch,
} from 'firebase/firestore';
import { db } from './firebase';
import { getCoupon, logAudit, newId, notifData, pdb, psave, type Actor } from './api';
import { normalizeCode, validateCustomerMessage, type CustomerMessage } from './logic';
import type { AppNotification, AuditEntry, Broadcast, CustomerNote, Order, Product, Review, UserProfile } from './types';

const snapList = <T,>(snap: { docs: { id: string; data: () => unknown }[] }) => snap.docs.map((d) => ({ id: d.id, ...(d.data() as object) }) as T);

/* ------------------------------------------------------------------ */
/* إشعارات العميل                                                       */
/* ------------------------------------------------------------------ */
export function watchNotifications(uid: string, cb: (n: AppNotification[]) => void): () => void {
  if (!db) {
    // المعاينة: تحديث فوري عند أي تغيير في البيانات المحلية (وفي التبويبات الأخرى)
    const tick = () => cb(pdb().notifications.filter((n) => n.uid === uid)); tick();
    window.addEventListener('talloubi-preview', tick); window.addEventListener('storage', tick);
    return () => { window.removeEventListener('talloubi-preview', tick); window.removeEventListener('storage', tick); };
  }
  return onSnapshot(query(collection(db, 'notifications'), where('uid', '==', uid)),
    (snap) => cb(snapList<AppNotification>(snap).sort((a, b) => b.createdAt - a.createdAt).slice(0, 100)), () => cb([]));
}

/* ------------------------------------------------------------------ */
/* الإشعار الخاص: رسالة من الإدارة لعميل بعينه (كوبون، استفسار، مشكلة) */
/* ------------------------------------------------------------------ */
export async function sendCustomerMessage(u: UserProfile, m: CustomerMessage, actor: Actor): Promise<void> {
  const errs = validateCustomerMessage(m);
  if (Object.keys(errs).length) throw new Error(Object.values(errs)[0]);
  const code = normalizeCode(m.code);
  if (code) {
    const c = await getCoupon(code);
    if (!c) throw new Error(`كود الخصم ${code} غير موجود. أنشئه أولاً من قسم أكواد الخصم.`);
    if (!c.active) throw new Error(`كود الخصم ${code} غير مفعّل. فعّله أولاً من قسم أكواد الخصم.`);
  }
  const data = notifData({ uid: u.uid, type: 'message', title: m.title.trim(), body: m.body.trim(), link: m.link, code: code || undefined });
  const audit = { action: 'إشعار خاص لعميل', target: u.email || u.name, details: `${data.title}${code ? ` · ${code}` : ''}` };
  if (!db) { const d = pdb(); d.notifications.unshift({ id: newId('n'), ...data }); psave(d); await logAudit(actor, audit); return; }
  await setDoc(doc(collection(db, 'notifications')), data);
  await logAudit(actor, audit);
}

/** الإشعارات الخاصة المرسلة لعميل وحالة قراءتها (للإدارة) */
export async function listCustomerMessages(uid: string): Promise<AppNotification[]> {
  if (!db) return pdb().notifications.filter((n) => n.uid === uid && n.type === 'message');
  const snap = await getDocs(query(collection(db, 'notifications'), where('uid', '==', uid), where('type', '==', 'message')));
  return snapList<AppNotification>(snap).sort((a, b) => b.createdAt - a.createdAt);
}

export async function markNotificationsRead(ids: string[]): Promise<void> {
  if (!ids.length) return;
  if (!db) { const d = pdb(); for (const n of d.notifications) if (ids.includes(n.id)) n.read = true; psave(d); return; }
  const batch = writeBatch(db);
  for (const id of ids.slice(0, 400)) batch.update(doc(db, 'notifications', id), { read: true });
  await batch.commit();
}

export async function deleteNotification(id: string): Promise<void> {
  if (!db) { const d = pdb(); d.notifications = d.notifications.filter((n) => n.id !== id); psave(d); return; }
  await deleteDoc(doc(db, 'notifications', id));
}

/* ------------------------------------------------------------------ */
/* الإشعارات التسويقية العامة (عروض ومنتجات جديدة)                        */
/* ------------------------------------------------------------------ */
/** للعملاء: المفعّلة التي حان وقتها؛ للإدارة: الكل */
export async function listBroadcasts(all = false): Promise<Broadcast[]> {
  const now = Date.now();
  let list: Broadcast[];
  if (!db) list = pdb().broadcasts;
  else {
    try {
      const snap = await getDocs(all ? collection(db, 'broadcasts') : query(collection(db, 'broadcasts'), where('active', '==', true)));
      list = snapList<Broadcast>(snap);
    } catch { return []; }
  }
  return list.filter((b) => all || (b.active && b.at <= now)).sort((a, b) => b.at - a.at);
}

export async function saveBroadcast(b: Broadcast, actor: Actor): Promise<void> {
  const id = b.id || (db ? doc(collection(db, 'broadcasts')).id : newId('b'));
  const data = { title: b.title.trim().slice(0, 120), body: b.body.trim().slice(0, 500), link: b.link.trim(), type: b.type, at: b.at, active: b.active, createdBy: actor.uid };
  if (!db) { const d = pdb(); d.broadcasts = [...d.broadcasts.filter((x) => x.id !== id), { id, ...data }]; psave(d); }
  else await setDoc(doc(db, 'broadcasts', id), data);
  if (!b.id) await logAudit(actor, { action: 'إشعار تسويقي', target: data.title, details: data.body });
}

export async function deleteBroadcast(id: string): Promise<void> {
  if (!db) { const d = pdb(); d.broadcasts = d.broadcasts.filter((x) => x.id !== id); psave(d); return; }
  await deleteDoc(doc(db, 'broadcasts', id));
}

/** الإشعارات العامة المقروءة على هذا الجهاز */
const bcKey = (uid: string) => `talloubi-bc-read:${uid}`;
export function readBroadcastIds(uid: string): string[] {
  try { return JSON.parse(localStorage.getItem(bcKey(uid)) ?? '[]') as string[]; } catch { return []; }
}
export function markBroadcastsRead(uid: string, ids: string[]): void {
  try { localStorage.setItem(bcKey(uid), JSON.stringify([...new Set([...readBroadcastIds(uid), ...ids])].slice(-300))); } catch { /* تجاهل */ }
}

/* ------------------------------------------------------------------ */
/* تقييم المنتجات — بعد الاستلام فقط (reviews/{orderId}_{lineIndex})     */
/* ------------------------------------------------------------------ */
export const reviewId = (orderId: string, lineIndex: number) => `${orderId}_${lineIndex}`;

export async function productReviews(productId: string): Promise<Review[]> {
  if (!db) return pdb().reviews.filter((r) => r.productId === productId).sort((a, b) => b.createdAt - a.createdAt);
  try {
    const snap = await getDocs(query(collection(db, 'reviews'), where('productId', '==', productId)));
    return snapList<Review>(snap).sort((a, b) => b.createdAt - a.createdAt);
  } catch { return []; }
}

export async function myReviews(uid: string): Promise<Review[]> {
  if (!db) return pdb().reviews.filter((r) => r.uid === uid);
  const snap = await getDocs(query(collection(db, 'reviews'), where('uid', '==', uid)));
  return snapList<Review>(snap).sort((a, b) => b.createdAt - a.createdAt);
}

export async function saveReview(o: Order, lineIndex: number, rating: number, text: string, user: UserProfile): Promise<Review> {
  if (o.status !== 'delivered') throw new Error('يتاح التقييم بعد استلام الطلب');
  const line = o.lines[lineIndex];
  if (!line) throw new Error('هذا المنتج غير موجود في الطلب');
  const r = Math.max(1, Math.min(5, Math.round(rating)));
  const id = reviewId(o.id, lineIndex);
  const data: Omit<Review, 'id'> = {
    uid: user.uid, name: (user.name || 'عميل طلوبي').slice(0, 80), orderId: o.id, productId: line.productId, rating: r, text: text.trim().slice(0, 1000), createdAt: Date.now(),
  };
  if (!db) { const d = pdb(); d.reviews = [...d.reviews.filter((x) => x.id !== id), { id, ...data }]; psave(d); return { id, ...data }; }
  await setDoc(doc(db, 'reviews', id), data);
  return { id, ...data };
}

export async function deleteReview(id: string, actor?: Actor): Promise<void> {
  if (!db) { const d = pdb(); d.reviews = d.reviews.filter((x) => x.id !== id); psave(d); }
  else await deleteDoc(doc(db, 'reviews', id));
  if (actor) await logAudit(actor, { action: 'حذف تقييم', target: id, details: '' });
}

export async function allReviews(): Promise<Review[]> {
  if (!db) return pdb().reviews;
  const snap = await getDocs(collection(db, 'reviews'));
  return snapList<Review>(snap).sort((a, b) => b.createdAt - a.createdAt);
}

/* ------------------------------------------------------------------ */
/* العملاء: الحظر والملاحظات الإدارية                                     */
/* ------------------------------------------------------------------ */
export async function setBanned(u: UserProfile, banned: boolean, actor: Actor): Promise<void> {
  if (!db) { const d = pdb(); const x = d.users.find((y) => y.uid === u.uid); if (x) x.banned = banned; psave(d); }
  else await updateDoc(doc(db, 'users', u.uid), { banned });
  await logAudit(actor, { action: banned ? 'حظر عميل' : 'فك حظر عميل', target: u.email || u.name, details: u.name });
}

export async function getCustomerNote(uid: string): Promise<CustomerNote | null> {
  if (!db) return pdb().notes[uid] ?? null;
  const s = await getDoc(doc(db, 'customerNotes', uid));
  return s.exists() ? (s.data() as CustomerNote) : null;
}

export async function saveCustomerNote(uid: string, note: string, actor: Actor): Promise<CustomerNote> {
  const data: CustomerNote = { note: note.trim().slice(0, 2000), updatedAt: Date.now(), by: actor.uid, byName: actor.name.slice(0, 80) };
  if (!db) { const d = pdb(); d.notes[uid] = data; psave(d); return data; }
  await setDoc(doc(db, 'customerNotes', uid), data);
  return data;
}

/* ------------------------------------------------------------------ */
/* سجل النشاط                                                           */
/* ------------------------------------------------------------------ */
export async function listAudit(): Promise<AuditEntry[]> {
  if (!db) return pdb().audit;
  const snap = await getDocs(collection(db, 'auditLog'));
  return snapList<AuditEntry>(snap).sort((a, b) => b.at - a.at).slice(0, 500);
}

/* ------------------------------------------------------------------ */
/* حذف منتج (مع مخزونه وصوره المرفوعة)                                   */
/* ------------------------------------------------------------------ */
export async function deleteProduct(p: Product, actor: Actor): Promise<void> {
  const imgs = p.images.filter((x) => x.startsWith('fs:')).map((x) => x.slice(3));
  if (!db) {
    const d = pdb(); d.products = d.products.filter((x) => x.id !== p.id); for (const i of imgs) delete d.images[i]; psave(d);
  } else {
    const batch = writeBatch(db);
    batch.delete(doc(db, 'products', p.id));
    for (const v of p.variants) batch.delete(doc(db, 'stock', `${p.id}__${v.id}`));
    for (const i of imgs) batch.delete(doc(db, 'productImages', i));
    await batch.commit();
  }
  await logAudit(actor, { action: 'حذف منتج', target: p.name, details: `${p.variants.length} خيار` });
}

/* ------------------------------------------------------------------ */
/* النسخ الاحتياطي والاستعادة                                             */
/* ------------------------------------------------------------------ */
/** المجموعات التي تُنسخ احتياطياً (نفس القائمة في scripts/backup.mjs) */
export const BACKUP_COLLECTIONS = [
  'settings', 'categories', 'products', 'stock', 'productImages', 'cities', 'ads', 'coupons', 'orders', 'paymentProofs',
  'users', 'customerNotes', 'favorites', 'stockAlerts', 'notifications', 'broadcasts', 'reviews', 'auditLog',
] as const;

export interface BackupData {
  talloubi: 'backup';
  version: 1;
  createdAt: number;
  collections: Record<string, Record<string, unknown>>;
}

/** للمالك: يقرأ كل المجموعات (يستهلك قراءة واحدة لكل مستند) */
export async function exportAll(onProgress?: (name: string) => void): Promise<BackupData> {
  const out: BackupData = { talloubi: 'backup', version: 1, createdAt: Date.now(), collections: {} };
  if (!db) {
    out.collections.preview = { db: pdb() as unknown as Record<string, unknown> };
    return out;
  }
  for (const name of BACKUP_COLLECTIONS) {
    onProgress?.(name);
    const snap = await getDocs(collection(db, name));
    out.collections[name] = Object.fromEntries(snap.docs.map((d) => [d.id, d.data()]));
  }
  return out;
}

export function backupSummary(b: BackupData): { name: string; count: number }[] {
  return Object.entries(b.collections).map(([name, docs]) => ({ name, count: Object.keys(docs).length }));
}

export function parseBackup(text: string): BackupData {
  let x: unknown;
  try { x = JSON.parse(text); } catch { throw new Error('الملف ليس نسخة احتياطية صالحة'); }
  const b = x as BackupData;
  if (b?.talloubi !== 'backup' || b.version !== 1 || typeof b.collections !== 'object') throw new Error('الملف ليس نسخة احتياطية من طلوبي');
  return b;
}

/**
 * للمالك: يكتب مستندات النسخة فوق الموجود (لا يحذف ما أُضيف بعد النسخة).
 * سجل النشاط لا يُستعاد لأنه يُضاف إليه فقط.
 */
export async function restoreBackup(b: BackupData, actor: Actor, onProgress?: (done: number, total: number) => void): Promise<number> {
  if (!db) {
    const p = b.collections.preview?.db;
    if (!p) throw new Error('هذه النسخة من المتجر الحقيقي ولا تُستعاد في وضع المعاينة');
    localStorage.setItem('talloubi-preview-v1', JSON.stringify(p));
    return 1;
  }
  const entries: [string, string, unknown][] = [];
  for (const [name, docs] of Object.entries(b.collections)) {
    if (name === 'auditLog' || !(BACKUP_COLLECTIONS as readonly string[]).includes(name)) continue;
    for (const [id, data] of Object.entries(docs)) entries.push([name, id, data]);
  }
  // الصور كبيرة: دفعات صغيرة حتى لا تتجاوز حد حجم الدفعة (10MB)
  let done = 0;
  while (done < entries.length) {
    const batch = writeBatch(db);
    let size = 0; let n = 0;
    while (done + n < entries.length && n < 400) {
      const [name, id, data] = entries[done + n];
      const len = JSON.stringify(data).length;
      if (n > 0 && size + len > 7_000_000) break;
      batch.set(doc(db, name, id), data as Record<string, unknown>);
      size += len; n++;
    }
    await batch.commit();
    done += n;
    onProgress?.(done, entries.length);
  }
  await logAudit(actor, { action: 'استعادة نسخة احتياطية', target: new Date(b.createdAt).toISOString(), details: `${entries.length} مستند` });
  return entries.length;
}
