// اختبارات قواعد الأمان على محاكي Firebase المحلي فقط (مشروع demo-، لا يلمس الإنتاج)
// التشغيل: npm run test:rules
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from 'firebase/auth';
import {
  getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, updateDoc, collection, runTransaction, getDocs, query, where,
} from 'firebase/firestore';

const PROJECT = 'demo-talloubi';
const FS = 'http://127.0.0.1:8080';
let n = 0, failed = 0;

async function seed(path, fields) {
  // تجاوز القواعد في المحاكي فقط
  const body = { fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, typeof v === 'number' ? { integerValue: v } : v === null ? { nullValue: null } : { stringValue: v }])) };
  const r = await fetch(`${FS}/v1/projects/${PROJECT}/databases/(default)/documents/${path}`, { method: 'PATCH', headers: { Authorization: 'Bearer owner', 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error('seed failed ' + (await r.text()));
}

async function client(name, email) {
  const app = initializeApp({ apiKey: 'demo', projectId: PROJECT, authDomain: 'x' }, name);
  const auth = getAuth(app); connectAuthEmulator(auth, 'http://127.0.0.1:9099', { disableWarnings: true });
  const db = getFirestore(app); connectFirestoreEmulator(db, '127.0.0.1', 8080);
  let uid = null;
  if (email) uid = (await createUserWithEmailAndPassword(auth, email, 'secret123')).user.uid;
  return { db, uid };
}

async function expectOk(label, fn) { n++; try { await fn(); console.log('  ✓', label); } catch (e) { failed++; console.log('  ✗', label, '→', e.code || e.message); } }
async function expectDenied(label, fn) { n++; try { await fn(); failed++; console.log('  ✗', label, '→ سُمح به!'); } catch (e) { if (String(e.code).includes('permission-denied') || /insufficient|PERMISSION/.test(e.message)) console.log('  ✓', label); else { failed++; console.log('  ✗', label, '→', e.code || e.message); } } }

const order = (uid, extra = {}) => ({
  number: 'TL-261218-1234', uid, lines: [{ productId: 'p1', variantId: 'black', name: 'حقيبة', variantName: 'أسود', price: 95, image: '', qty: 2, preorder: false }],
  subtotal: 190, delivery: { name: 'سارة علي', phone: '0912345678', city: 'طرابلس', address: 'حي الأندلس' }, payment: 'cod', status: 'new', hasPreorder: false, createdAt: Date.now(), ...extra,
});

async function placeOrder(db, uid, qty = 2) {
  const ref = doc(collection(db, 'orders'));
  await runTransaction(db, async (tx) => {
    const s = doc(db, 'stock', 'p1__black'); const snap = await tx.get(s);
    const have = snap.data().qty; if (have < qty) throw new Error('out of stock');
    tx.update(s, { qty: have - qty, lastOrder: ref.id });
    tx.set(ref, order(uid, { lines: [{ ...order(uid).lines[0], qty }], subtotal: 95 * qty }));
  });
  return ref.id;
}

const guest = await client('guest');
const cust = await client('cust', 'c@test.ly');
const cust2 = await client('cust2', 'c2@test.ly');
const staff = await client('staff', 's@test.ly');
const admin = await client('admin', 'a@test.ly');
const owner = await client('owner', 'o@test.ly');

for (const [c, role] of [[staff, 'staff'], [admin, 'admin'], [owner, 'owner']]) await seed(`users/${c.uid}`, { email: 'x', name: role, role });
await seed('products/p1', { name: 'حقيبة', categoryId: 'bags' });
await seed('stock/p1__black', { qty: 5, lastOrder: null });

console.log('الكتالوج');
await expectOk('الزائر يقرأ المنتجات', () => getDoc(doc(guest.db, 'products', 'p1')));
await expectDenied('الزائر لا يعدّل المنتجات', () => setDoc(doc(guest.db, 'products', 'p1'), { name: 'x' }));
await expectDenied('العميل لا يعدّل المنتجات', () => setDoc(doc(cust.db, 'products', 'p1'), { name: 'x' }));
await expectDenied('الموظف لا يعدّل المنتجات', () => setDoc(doc(staff.db, 'products', 'p1'), { name: 'x' }));
await expectOk('المدير يعدّل المنتجات', () => updateDoc(doc(admin.db, 'products', 'p1'), { name: 'حقيبة' }));

console.log('الحسابات والصلاحيات');
await expectOk('العميل ينشئ ملفه بدور customer', () => setDoc(doc(cust.db, 'users', cust.uid), { email: 'c@test.ly', name: 'عميل', phone: '', role: 'customer' }));
await expectDenied('لا أحد ينشئ ملفه بدور admin', () => setDoc(doc(cust2.db, 'users', cust2.uid), { email: 'c2', name: 'x', phone: '', role: 'admin' }));
await expectOk('العميل الثاني ينشئ ملفه', () => setDoc(doc(cust2.db, 'users', cust2.uid), { email: 'c2@test.ly', name: 'عميل2', phone: '', role: 'customer' }));
await expectDenied('العميل لا يرفع صلاحيته', () => updateDoc(doc(cust.db, 'users', cust.uid), { role: 'owner' }));
await expectOk('العميل يعدّل اسمه', () => updateDoc(doc(cust.db, 'users', cust.uid), { name: 'عميل جديد' }));
await expectDenied('العميل لا يقرأ ملف غيره', () => getDoc(doc(cust.db, 'users', cust2.uid)));
await expectDenied('الموظف لا يغيّر الأدوار', () => updateDoc(doc(staff.db, 'users', cust2.uid), { role: 'staff' }));
await expectOk('المدير يعيّن موظفاً', () => updateDoc(doc(admin.db, 'users', cust2.uid), { role: 'staff' }));
await expectDenied('المدير لا يعيّن مديراً', () => updateDoc(doc(admin.db, 'users', cust2.uid), { role: 'admin' }));
await expectDenied('المدير لا يغيّر دور المالك', () => updateDoc(doc(admin.db, 'users', owner.uid), { role: 'customer' }));
await expectOk('المالك يعيّن مديراً', () => updateDoc(doc(owner.db, 'users', cust2.uid), { role: 'admin' }));
await expectDenied('المالك لا يعيّن مالكاً آخر', () => updateDoc(doc(owner.db, 'users', cust2.uid), { role: 'owner' }));
await expectOk('المالك يعيد الدور إلى عميل', () => updateDoc(doc(owner.db, 'users', cust2.uid), { role: 'customer' }));

console.log('الطلبات والمخزون');
let gid, cid;
await expectOk('الزائر يطلب (الدفع عند الاستلام) وينقص المخزون في نفس المعاملة', async () => { gid = await placeOrder(guest.db, null, 2); });
await expectOk('العميل المسجّل يطلب', async () => { cid = await placeOrder(cust.db, cust.uid, 1); });
await expectOk('المخزون أصبح 2', async () => { const q = (await getDoc(doc(guest.db, 'stock', 'p1__black'))).data().qty; if (q !== 2) throw new Error('qty=' + q); });
await expectDenied('لا يمكن إنقاص المخزون بدون طلب', () => updateDoc(doc(cust.db, 'stock', 'p1__black'), { qty: 0, lastOrder: 'fake' }));
await expectDenied('لا يمكن زيادة المخزون', () => updateDoc(doc(cust.db, 'stock', 'p1__black'), { qty: 50 }));
await expectDenied('لا يُقبل طلب بحالة «وصل»', () => setDoc(doc(collection(guest.db, 'orders')), order(null, { status: 'delivered' })));
await expectDenied('لا يُقبل طلب بدفع غير الاستلام', () => setDoc(doc(collection(guest.db, 'orders')), order(null, { payment: 'card' })));
await expectDenied('لا يُنشأ طلب باسم مستخدم آخر', () => setDoc(doc(collection(cust.db, 'orders')), order(cust2.uid)));
await expectOk('العميل يقرأ طلبه', () => getDoc(doc(cust.db, 'orders', cid)));
await expectOk('العميل يستعلم عن طلباته فقط', () => getDocs(query(collection(cust.db, 'orders'), where('uid', '==', cust.uid))));
await expectDenied('العميل لا يقرأ طلب غيره', () => getDoc(doc(cust2.db, 'orders', cid)));
await expectDenied('الزائر لا يقرأ الطلبات', () => getDoc(doc(guest.db, 'orders', gid)));
await expectDenied('العميل لا يغيّر حالة طلبه', () => updateDoc(doc(cust.db, 'orders', cid), { status: 'delivered' }));
await expectOk('الموظف يقرأ كل الطلبات', () => getDocs(collection(staff.db, 'orders')));
await expectOk('الموظف يغيّر حالة الطلب', () => updateDoc(doc(staff.db, 'orders', cid), { status: 'confirmed' }));
await expectDenied('الموظف لا يعدّل محتوى الطلب', () => updateDoc(doc(staff.db, 'orders', cid), { subtotal: 1 }));
await expectOk('الموظف يعدّل المخزون', () => updateDoc(doc(staff.db, 'stock', 'p1__black'), { qty: 10, lastOrder: null }));

console.log(`\n${n - failed}/${n} ناجح`);
process.exit(failed ? 1 : 0);
