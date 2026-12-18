// نسخة احتياطية مشفرة لكل بيانات Firestore — يُشغَّل من GitHub Actions (backup.yml).
// المتغيرات: GOOGLE_APPLICATION_CREDENTIALS (ملف حساب الخدمة)، BACKUP_PASSWORD، FIREBASE_PROJECT (اختياري)، OUT (مسار الملف).
// يقرأ فقط ولا يعدّل أي بيانات. يحتاج firebase-admin (يُثبَّت داخل سير العمل فقط).
import { readFileSync, writeFileSync } from 'node:fs';
import { initializeApp, cert } from 'firebase-admin/app';
import { getFirestore, Timestamp } from 'firebase-admin/firestore';
import { encryptText } from './backup-crypto.mjs';

// نفس القائمة في src/lib/api-extra.ts (BACKUP_COLLECTIONS)
export const COLLECTIONS = [
  'settings', 'categories', 'products', 'stock', 'productImages', 'cities', 'ads', 'coupons', 'orders', 'paymentProofs',
  'users', 'customerNotes', 'favorites', 'stockAlerts', 'notifications', 'broadcasts', 'reviews', 'auditLog',
];

const sa = JSON.parse(readFileSync(process.env.GOOGLE_APPLICATION_CREDENTIALS, 'utf8'));
const projectId = process.env.FIREBASE_PROJECT || sa.project_id;
initializeApp({ credential: cert(sa), projectId });
const db = getFirestore();

const plain = (v) => {
  if (v instanceof Timestamp) return v.toMillis();
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
};

const out = { talloubi: 'backup', version: 1, createdAt: Date.now(), collections: {} };
let total = 0;
for (const name of COLLECTIONS) {
  const snap = await db.collection(name).get();
  out.collections[name] = Object.fromEntries(snap.docs.map((d) => [d.id, plain(d.data())]));
  total += snap.size;
  console.log(`${name}: ${snap.size}`);
}
const enc = await encryptText(JSON.stringify(out), process.env.BACKUP_PASSWORD);
const file = process.env.OUT || `talloubi-backup-${new Date().toISOString().slice(0, 10)}.json`;
writeFileSync(file, JSON.stringify(enc));
console.log(`Encrypted backup written: ${file} (${total} documents)`);
