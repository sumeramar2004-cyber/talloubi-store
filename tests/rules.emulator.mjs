// اختبارات قواعد الأمان على محاكي Firebase المحلي فقط (مشروع demo-، لا يلمس الإنتاج)
// التشغيل: npm run test:rules
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from 'firebase/auth';
import {
  getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, runTransaction, getDocs, query, where, writeBatch,
} from 'firebase/firestore';

const PROJECT = 'demo-talloubi';
const FS = 'http://127.0.0.1:8080';
let n = 0, failed = 0;

async function seed(path, fields) {
  // تجاوز القواعد في المحاكي فقط
  const val = (v) => typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: v } : { doubleValue: v })
    : typeof v === 'boolean' ? { booleanValue: v } : v === null ? { nullValue: null }
    : typeof v === 'object' ? { mapValue: { fields: Object.fromEntries(Object.entries(v).map(([k, x]) => [k, val(x)])) } } : { stringValue: v };
  const body = { fields: Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, val(v)])) };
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

const LINE = { productId: 'p1', variantId: 'black', name: 'حقيبة', variantName: 'أسود', price: 95, image: '', qty: 1, preorder: false };
// طلب صالح افتراضياً: طرابلس، توصيل 15، دفع عند الاستلام
const order = (uid, extra = {}) => {
  const qty = extra.qty ?? 1; delete extra.qty;
  const subtotal = 95 * qty;
  return {
    number: 'TL-261218-1234', uid, lines: [{ ...LINE, qty }], subtotal,
    delivery: { name: 'سارة علي', phone: '0912345678', city: 'طرابلس', address: 'حي الأندلس' },
    payment: 'cod', status: 'new', hasPreorder: false, createdAt: Date.now(),
    cityId: 'tripoli', deliveryFee: 15, total: subtotal + 15, paymentStatus: 'unpaid', transferRef: '', hasProof: false, couponCode: '', discount: 0, ...extra,
  };
};
const otherCity = { cityId: null, deliveryFee: null, total: null, delivery: { name: 'سارة علي', phone: '0912345678', city: 'غات', address: 'وسط المدينة' } };

async function placeOrder(db, uid, extra = {}, { bumpCoupon = true, uses = 1 } = {}) {
  const ref = doc(collection(db, 'orders'));
  const o = order(uid, extra);
  await runTransaction(db, async (tx) => {
    const s = doc(db, 'stock', 'p1__black'); const snap = await tx.get(s);
    const c = o.couponCode ? doc(db, 'coupons', o.couponCode) : null; const cs = c ? await tx.get(c) : null;
    const have = snap.data().qty; const qty = o.lines[0].qty; if (have < qty) throw new Error('out of stock');
    tx.update(s, { qty: have - qty, lastOrder: ref.id });
    if (c && bumpCoupon) tx.update(c, { uses: cs.data().uses + uses, lastOrder: ref.id });
    tx.set(ref, o);
  });
  return ref.id;
}

const guest = await client('guest');
const cust = await client('cust', 'c@test.ly');
const cust2 = await client('cust2', 'c2@test.ly');
const staff = await client('staff', 's@test.ly');
const admin = await client('admin', 'a@test.ly');
const owner = await client('owner', 'o@test.ly');

for (const [c, role] of [[staff, 'staff'], [admin, 'admin'], [owner, 'owner']]) await seed(`users/${c.uid}`, { email: 'x', name: role, phone: '0910000000', city: 'طرابلس', cityId: null, role });
await seed('products/p1', { name: 'حقيبة', categoryId: 'bags', price: 95, active: true });
await seed('stock/p1__black', { qty: 10, lastOrder: null });

const PROFILE = { name: 'عميل تجريبي', phone: '0912345678', city: 'طرابلس', cityId: 'tripoli', role: 'customer' };
const IMG = 'data:image/jpeg;base64,' + 'A'.repeat(4000);

console.log('الكتالوج');
await expectOk('الزائر يقرأ المنتجات', () => getDoc(doc(guest.db, 'products', 'p1')));
await expectDenied('الزائر لا يعدّل المنتجات', () => setDoc(doc(guest.db, 'products', 'p1'), { name: 'x' }));
await expectDenied('العميل لا يعدّل المنتجات (ولا الأسعار)', () => updateDoc(doc(cust.db, 'products', 'p1'), { price: 1 }));
await expectDenied('الموظف لا يعدّل المنتجات', () => setDoc(doc(staff.db, 'products', 'p1'), { name: 'x' }));
await expectOk('المدير يعدّل المنتجات', () => updateDoc(doc(admin.db, 'products', 'p1'), { name: 'حقيبة' }));

console.log('الحسابات والصلاحيات');
await expectDenied('إنشاء ملف بدون هاتف مرفوض', () => setDoc(doc(cust.db, 'users', cust.uid), { email: 'c@test.ly', ...PROFILE, phone: '' }));
await expectDenied('إنشاء ملف بدون مدينة مرفوض', () => setDoc(doc(cust.db, 'users', cust.uid), { email: 'c@test.ly', ...PROFILE, city: '' }));
await expectOk('العميل ينشئ ملفه بالحقول الإجبارية ودور customer', () => setDoc(doc(cust.db, 'users', cust.uid), { email: 'c@test.ly', ...PROFILE }));
await expectDenied('لا أحد ينشئ ملفه بدور admin', () => setDoc(doc(cust2.db, 'users', cust2.uid), { email: 'c2', ...PROFILE, role: 'admin' }));
await expectOk('العميل الثاني ينشئ ملفه («مدينة أخرى»)', () => setDoc(doc(cust2.db, 'users', cust2.uid), { email: 'c2@test.ly', ...PROFILE, city: 'غات', cityId: null }));
await expectDenied('العميل لا يرفع صلاحيته', () => updateDoc(doc(cust.db, 'users', cust.uid), { role: 'owner' }));
await expectOk('العميل يعدّل اسمه وهاتفه ومدينته', () => updateDoc(doc(cust.db, 'users', cust.uid), { name: 'عميل جديد', phone: '0923456789', city: 'طرابلس', cityId: 'tripoli' }));
await expectDenied('العميل لا يمسح هاتفه', () => updateDoc(doc(cust.db, 'users', cust.uid), { phone: '' }));
await expectDenied('العميل لا يغيّر بريده في الملف', () => updateDoc(doc(cust.db, 'users', cust.uid), { email: 'z@z.ly' }));
await expectDenied('العميل لا يقرأ ملف غيره', () => getDoc(doc(cust.db, 'users', cust2.uid)));
await expectDenied('الموظف لا يغيّر الأدوار', () => updateDoc(doc(staff.db, 'users', cust2.uid), { role: 'staff' }));
await expectDenied('الموظف لا يرفع نفسه', () => updateDoc(doc(staff.db, 'users', staff.uid), { role: 'owner' }));
await expectOk('المدير يعيّن موظفاً', () => updateDoc(doc(admin.db, 'users', cust2.uid), { role: 'staff' }));
await expectDenied('المدير لا يعيّن مديراً', () => updateDoc(doc(admin.db, 'users', cust2.uid), { role: 'admin' }));
await expectDenied('المدير لا يغيّر دور المالك', () => updateDoc(doc(admin.db, 'users', owner.uid), { role: 'customer' }));
await expectOk('المالك يعيّن مديراً', () => updateDoc(doc(owner.db, 'users', cust2.uid), { role: 'admin' }));
await expectDenied('المالك لا يعيّن مالكاً آخر', () => updateDoc(doc(owner.db, 'users', cust2.uid), { role: 'owner' }));
await expectOk('المالك يعيد الدور إلى عميل', () => updateDoc(doc(owner.db, 'users', cust2.uid), { role: 'customer' }));

console.log('إعدادات المتجر وبيانات البنك');
const SETTINGS = {
  payments: { cod: true, bank: true }, contact: { whatsapp: '218910000000', instagram: '', facebook: '', tiktok: '' },
  about: '', deliveryNote: '', pages: { privacy: '', terms: '', returns: '', faq: '' },
};
await expectDenied('العميل لا يعدّل إعدادات المتجر', () => setDoc(doc(cust.db, 'settings', 'public'), SETTINGS));
await expectDenied('الموظف لا يعدّل إعدادات المتجر', () => setDoc(doc(staff.db, 'settings', 'public'), SETTINGS));
await expectDenied('رابط تواصل غير https مرفوض', () => setDoc(doc(admin.db, 'settings', 'public'), { ...SETTINGS, contact: { ...SETTINGS.contact, instagram: 'javascript:alert(1)' } }));
await expectOk('المدير يفعّل الدفع عند الاستلام والتحويل', () => setDoc(doc(admin.db, 'settings', 'public'), SETTINGS));
await expectOk('الزائر يقرأ الإعدادات العامة', () => getDoc(doc(guest.db, 'settings', 'public')));
const BANK = { bankName: 'مصرف', accountName: 'صاحب الحساب', accountNumber: '123', iban: '', instructions: '' };
await expectDenied('العميل لا يعدّل بيانات البنك', () => setDoc(doc(cust.db, 'settings', 'bank'), BANK));
await expectDenied('الموظف لا يعدّل بيانات البنك', () => setDoc(doc(staff.db, 'settings', 'bank'), BANK));
await expectDenied('المدير لا يعدّل بيانات البنك (المالك فقط)', () => setDoc(doc(admin.db, 'settings', 'bank'), BANK));
await expectOk('المالك يحفظ بيانات البنك', () => setDoc(doc(owner.db, 'settings', 'bank'), BANK));
await expectOk('العميل المسجّل يقرأ بيانات البنك', () => getDoc(doc(cust.db, 'settings', 'bank')));
await expectDenied('الزائر لا يقرأ بيانات البنك', () => getDoc(doc(guest.db, 'settings', 'bank')));
await expectDenied('لا مستندات إعدادات أخرى', () => setDoc(doc(owner.db, 'settings', 'other'), { a: 1 }));

console.log('مدن التوصيل');
await expectDenied('العميل لا يضيف مدينة', () => setDoc(doc(cust.db, 'cities', 'x'), { name: 'مدينة', fee: 1, active: true, order: 1 }));
await expectDenied('الموظف لا يضيف مدينة', () => setDoc(doc(staff.db, 'cities', 'x'), { name: 'مدينة', fee: 1, active: true, order: 1 }));
await expectDenied('سعر توصيل سالب مرفوض', () => setDoc(doc(admin.db, 'cities', 'x'), { name: 'مدينة', fee: -5, active: true, order: 1 }));
await expectOk('المدير يضيف طرابلس بسعر 15', () => setDoc(doc(admin.db, 'cities', 'tripoli'), { name: 'طرابلس', fee: 15, active: true, order: 1 }));
await expectOk('المدير يضيف مدينة معطّلة', () => setDoc(doc(admin.db, 'cities', 'sabha'), { name: 'سبها', fee: 40, active: false, order: 2 }));
await expectOk('المدير يضيف مدينة للحذف', () => setDoc(doc(admin.db, 'cities', 'misrata'), { name: 'مصراتة', fee: 20, active: true, order: 3 }));
await expectOk('الزائر يقرأ المدن', () => getDocs(collection(guest.db, 'cities')));
await expectDenied('العميل لا يغيّر سعر مدينة', () => updateDoc(doc(cust.db, 'cities', 'tripoli'), { fee: 0 }));

console.log('إعلانات الصفحة الرئيسية');
const AD = { title: 'وصل حديثاً', description: '', image: IMG, buttonText: 'تسوّق', link: '/shop', productId: '', active: true, order: 1, startAt: null, endAt: null, createdAt: Date.now() };
await expectDenied('العميل لا ينشئ إعلاناً', () => setDoc(doc(cust.db, 'ads', 'a1'), AD));
await expectDenied('الموظف لا ينشئ إعلاناً', () => setDoc(doc(staff.db, 'ads', 'a1'), AD));
await expectDenied('رابط javascript: مرفوض', () => setDoc(doc(admin.db, 'ads', 'a1'), { ...AD, link: 'javascript:alert(1)' }));
await expectDenied('صورة SVG مرفوضة', () => setDoc(doc(admin.db, 'ads', 'a1'), { ...AD, image: 'data:image/svg+xml;base64,AAAA' }));
await expectOk('المدير ينشئ إعلاناً مفعّلاً بصورة مضغوطة', () => setDoc(doc(admin.db, 'ads', 'a1'), AD));
await expectOk('المدير ينشئ إعلاناً مخفياً برابط خارجي', () => setDoc(doc(admin.db, 'ads', 'a2'), { ...AD, active: false, link: 'https://example.com/x', image: 'https://example.com/a.jpg' }));
await expectOk('الزائر يستعلم عن الإعلانات المفعّلة', () => getDocs(query(collection(guest.db, 'ads'), where('active', '==', true))));
await expectDenied('الزائر لا يقرأ الإعلانات المخفية', () => getDoc(doc(guest.db, 'ads', 'a2')));
await expectDenied('الزائر لا يستعلم عن كل الإعلانات', () => getDocs(collection(guest.db, 'ads')));
await expectOk('المدير يقرأ كل الإعلانات', () => getDocs(collection(admin.db, 'ads')));
await expectOk('المدير يحذف إعلاناً', () => deleteDoc(doc(admin.db, 'ads', 'a2')));

console.log('الطلبات وأسعار التوصيل والمخزون');
let cid, otherId, bankId;
await expectDenied('الزائر لا يطلب بدون حساب', () => setDoc(doc(collection(guest.db, 'orders')), order(null)));
await expectOk('العميل يطلب (طرابلس +15، عند الاستلام) وينقص المخزون', async () => { cid = await placeOrder(cust.db, cust.uid, { qty: 2 }); });
await expectOk('المخزون أصبح 8', async () => { const q = (await getDoc(doc(guest.db, 'stock', 'p1__black'))).data().qty; if (q !== 8) throw new Error('qty=' + q); });
await expectDenied('سعر توصيل مختلف عن سعر المدينة مرفوض', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { deliveryFee: 5, total: 100 })));
await expectDenied('إجمالي غير مطابق مرفوض', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { total: 1 })));
await expectDenied('مدينة معطّلة مرفوضة', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { cityId: 'sabha', deliveryFee: 40, total: 135, delivery: { ...order(null).delivery, city: 'سبها' } })));
await expectDenied('مدينة غير موجودة مرفوضة', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { cityId: 'nope' })));
await expectOk('«مدينة أخرى» بدون سعر توصيل', async () => { otherId = await placeOrder(cust.db, cust.uid, otherCity); });
await expectDenied('«مدينة أخرى» بسعر مخترع مرفوض', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { ...otherCity, deliveryFee: 5, total: 100 })));
await expectOk('طلب بتحويل مصرفي مع رقم الحوالة → قيد المراجعة', async () => { bankId = await placeOrder(cust.db, cust.uid, { payment: 'bank', paymentStatus: 'pending_review', transferRef: 'TRX-1' }); });
await expectDenied('العميل لا ينشئ طلباً «مدفوعاً»', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { payment: 'bank', paymentStatus: 'paid' })));
await expectDenied('الدفع عند الاستلام لا يكون «قيد المراجعة»', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { paymentStatus: 'pending_review' })));
await expectDenied('لا يُقبل hasProof=true عند الإنشاء', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { payment: 'bank', hasProof: true })));
await expectDenied('لا يُقبل طلب بحالة «وصل»', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { status: 'delivered' })));
await expectDenied('لا يُقبل طلب بطريقة دفع غير معروفة', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { payment: 'card' })));
await expectDenied('لا يُنشأ طلب باسم مستخدم آخر', () => setDoc(doc(collection(cust.db, 'orders')), order(cust2.uid)));
await expectDenied('لا يمكن إنقاص المخزون بدون طلب', () => updateDoc(doc(cust.db, 'stock', 'p1__black'), { qty: 0, lastOrder: 'fake' }));
await expectDenied('لا يمكن زيادة المخزون', () => updateDoc(doc(cust.db, 'stock', 'p1__black'), { qty: 50 }));
await expectOk('العميل يقرأ طلبه', () => getDoc(doc(cust.db, 'orders', cid)));
await expectOk('العميل يستعلم عن طلباته فقط', () => getDocs(query(collection(cust.db, 'orders'), where('uid', '==', cust.uid))));
await expectDenied('العميل لا يقرأ طلب غيره', () => getDoc(doc(cust2.db, 'orders', cid)));
await expectDenied('الزائر لا يقرأ الطلبات', () => getDoc(doc(guest.db, 'orders', cid)));
await expectDenied('العميل لا يغيّر حالة طلبه', () => updateDoc(doc(cust.db, 'orders', cid), { status: 'delivered' }));
await expectDenied('العميل لا يغيّر سعر التوصيل', () => updateDoc(doc(cust.db, 'orders', otherId), { deliveryFee: 0, total: 95 }));

console.log('التحويل المصرفي وإثبات الدفع');
const sendProof = (c, id, patch = {}) => { const b = writeBatch(c.db); b.set(doc(c.db, 'paymentProofs', id), { uid: c.uid, image: IMG, createdAt: Date.now() }); b.update(doc(c.db, 'orders', id), { transferRef: 'TRX-1', hasProof: true, paymentStatus: 'pending_review', ...patch }); return b.commit(); };
await expectDenied('العميل لا يؤكد وصول الحوالة بنفسه', () => updateDoc(doc(cust.db, 'orders', bankId), { paymentStatus: 'paid' }));
await expectDenied('العميل لا يرسل إثباتاً لطلب غيره', () => sendProof(cust2, bankId));
await expectDenied('العميل لا يرسل إثباتاً لطلب «عند الاستلام»', () => sendProof(cust, cid));
await expectDenied('إثبات بصيغة غير صورة مرفوض', () => setDoc(doc(cust.db, 'paymentProofs', bankId), { uid: cust.uid, image: 'data:text/html;base64,AAAA', createdAt: 1 }));
await expectDenied('hasProof=true بدون صورة فعلية مرفوض', () => updateDoc(doc(cust.db, 'orders', bankId), { hasProof: true, paymentStatus: 'pending_review' }));
await expectDenied('العميل لا يعدّل المجموع مع الإثبات', () => sendProof(cust, bankId, { subtotal: 1 }));
await expectOk('العميل يرسل صورة الإثبات ورقم الحوالة', () => sendProof(cust, bankId));
await expectOk('صورة إثبات بحجم ~700KB مقبولة', () => setDoc(doc(cust.db, 'paymentProofs', bankId), { uid: cust.uid, image: 'data:image/webp;base64,' + 'Ab+/'.repeat(175000), createdAt: Date.now() }));
await expectDenied('صورة أكبر من الحد مرفوضة', () => setDoc(doc(cust.db, 'paymentProofs', bankId), { uid: cust.uid, image: 'data:image/webp;base64,' + 'A'.repeat(950000), createdAt: Date.now() }));
await expectOk('العميل يقرأ إثباته', () => getDoc(doc(cust.db, 'paymentProofs', bankId)));
await expectDenied('عميل آخر لا يقرأ الإثبات', () => getDoc(doc(cust2.db, 'paymentProofs', bankId)));
await expectDenied('الموظف لا يقرأ الإثبات', () => getDoc(doc(staff.db, 'paymentProofs', bankId)));
await expectDenied('الموظف لا يقبل الدفع', () => updateDoc(doc(staff.db, 'orders', bankId), { paymentStatus: 'paid' }));
await expectOk('المدير يقرأ الإثبات', () => getDoc(doc(admin.db, 'paymentProofs', bankId)));
await expectOk('المدير يرفض الإثبات مع ملاحظة', () => updateDoc(doc(admin.db, 'orders', bankId), { paymentStatus: 'rejected', paymentNote: 'المبلغ غير مطابق' }));
await expectOk('العميل يعيد الإرسال بعد الرفض', () => sendProof(cust, bankId));
await expectOk('المدير يقبل الدفع', () => updateDoc(doc(admin.db, 'orders', bankId), { paymentStatus: 'paid', paymentNote: '' }));
await expectDenied('العميل لا يعدّل الدفع بعد قبوله', () => sendProof(cust, bankId));
await expectDenied('المدير لا يضع حالة دفع غير معروفة', () => updateDoc(doc(admin.db, 'orders', bankId), { paymentStatus: 'free' }));

console.log('سعر التوصيل لـ«مدينة أخرى»');
await expectDenied('الموظف لا يحدد سعر التوصيل', () => updateDoc(doc(staff.db, 'orders', otherId), { deliveryFee: 30, total: 125 }));
await expectDenied('المدير لا يضع إجمالياً غير مطابق', () => updateDoc(doc(admin.db, 'orders', otherId), { deliveryFee: 30, total: 10 }));
await expectOk('المدير يحدد سعر التوصيل 30 والإجمالي 125', () => updateDoc(doc(admin.db, 'orders', otherId), { deliveryFee: 30, total: 125 }));
await expectDenied('المدير لا يغيّر أصناف الطلب', () => updateDoc(doc(admin.db, 'orders', otherId), { subtotal: 1 }));

console.log('الموظف وحذف المدن');
await expectOk('الموظف يقرأ كل الطلبات', () => getDocs(collection(staff.db, 'orders')));
await expectOk('الموظف يغيّر حالة الطلب', () => updateDoc(doc(staff.db, 'orders', cid), { status: 'confirmed' }));
await expectDenied('الموظف لا يعدّل محتوى الطلب', () => updateDoc(doc(staff.db, 'orders', cid), { subtotal: 1 }));
await expectOk('الموظف يعدّل المخزون', () => updateDoc(doc(staff.db, 'stock', 'p1__black'), { qty: 10, lastOrder: null }));
await expectOk('المدير يغيّر سعر طرابلس إلى 25', () => updateDoc(doc(admin.db, 'cities', 'tripoli'), { fee: 25 }));
await expectOk('الطلب القديم يحتفظ بسعر 15', async () => { const o = (await getDoc(doc(cust.db, 'orders', cid))).data(); if (o.deliveryFee !== 15 || o.total !== 205) throw new Error(JSON.stringify([o.deliveryFee, o.total])); });
await expectDenied('طلب جديد بالسعر القديم 15 مرفوض', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid)));
await expectOk('المدير يحذف مدينة', () => deleteDoc(doc(admin.db, 'cities', 'misrata')));
await expectDenied('الطلب على مدينة محذوفة مرفوض', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { cityId: 'misrata', deliveryFee: 20, total: 115, delivery: { ...order(null).delivery, city: 'مصراتة' } })));

console.log('الإلغاء وإعادة المخزون');
const stockQty = async () => (await getDoc(doc(guest.db, 'stock', 'p1__black'))).data().qty;
let x1, x2;
await expectOk('طلب للإلغاء', async () => { x1 = await placeOrder(cust.db, cust.uid, { ...otherCity, qty: 3 }); });
await expectDenied('العميل لا يلغي مع restocked=true', () => updateDoc(doc(cust.db, 'orders', x1), { status: 'cancelled', restocked: true, cancelledBy: 'customer' }));
await expectDenied('عميل آخر لا يلغي الطلب', () => updateDoc(doc(cust2.db, 'orders', x1), { status: 'cancelled', restocked: false, cancelledBy: 'customer' }));
await expectOk('العميل يلغي طلبه الجديد', () => updateDoc(doc(cust.db, 'orders', x1), { status: 'cancelled', restocked: false, cancelledBy: 'customer' }));
await expectDenied('العميل لا يعيد المخزون بنفسه', () => updateDoc(doc(cust.db, 'stock', 'p1__black'), { qty: 100, lastOrder: null }));
let before;
await expectOk('الموظف يعيد المخزون في معاملة', async () => {
  before = await stockQty();
  await runTransaction(staff.db, async (tx) => { const s = doc(staff.db, 'stock', 'p1__black'); const q = (await tx.get(s)).data().qty; tx.update(s, { qty: q + 3, lastOrder: null }); tx.update(doc(staff.db, 'orders', x1), { restocked: true }); });
  if (await stockQty() !== before + 3) throw new Error('stock not restored');
});
await expectDenied('لا رجوع عن الإلغاء', () => updateDoc(doc(staff.db, 'orders', x1), { status: 'new' }));
await expectOk('طلب مؤكد', async () => { x2 = await placeOrder(cust.db, cust.uid, otherCity); await updateDoc(doc(staff.db, 'orders', x2), { status: 'confirmed' }); });
await expectDenied('العميل لا يلغي طلباً مؤكداً', () => updateDoc(doc(cust.db, 'orders', x2), { status: 'cancelled', restocked: false, cancelledBy: 'customer' }));
await expectDenied('العميل لا يلغي طلباً حوالته قيد المراجعة', async () => { const id = await placeOrder(cust.db, cust.uid, { ...otherCity, payment: 'bank', paymentStatus: 'pending_review', transferRef: 'T1' }); await updateDoc(doc(cust.db, 'orders', id), { status: 'cancelled', restocked: false, cancelledBy: 'customer' }); });
await expectOk('المدير يلغي ويعيد المخزون', () => updateDoc(doc(admin.db, 'orders', x2), { status: 'cancelled', restocked: true, cancelledBy: 'admin' }));

console.log('أكواد الخصم');
const COUPON = { code: 'SAVE10', type: 'percent', value: 10, active: true, minSubtotal: 0, startAt: null, endAt: null, maxUses: 0, uses: 0, lastOrder: null };
await expectDenied('العميل لا ينشئ كود خصم', () => setDoc(doc(cust.db, 'coupons', 'SAVE10'), COUPON));
await expectDenied('الموظف لا ينشئ كود خصم', () => setDoc(doc(staff.db, 'coupons', 'SAVE10'), COUPON));
await expectDenied('نسبة أكبر من 100 مرفوضة', () => setDoc(doc(admin.db, 'coupons', 'SAVE10'), { ...COUPON, value: 150 }));
await expectDenied('كود لا يطابق معرّف المستند مرفوض', () => setDoc(doc(admin.db, 'coupons', 'SAVE10'), { ...COUPON, code: 'OTHER' }));
await expectOk('المدير ينشئ SAVE10 (10%)', () => setDoc(doc(admin.db, 'coupons', 'SAVE10'), COUPON));
await expectOk('المدير ينشئ FIX5 (5 د.ل، حد استخدام 1)', () => setDoc(doc(admin.db, 'coupons', 'FIX5'), { ...COUPON, code: 'FIX5', type: 'fixed', value: 5, maxUses: 1 }));
await expectOk('المدير ينشئ OLD منتهي', () => setDoc(doc(admin.db, 'coupons', 'OLD'), { ...COUPON, code: 'OLD', endAt: Date.now() - 1000 }));
await expectOk('العميل يقرأ كوداً يعرفه', () => getDoc(doc(cust.db, 'coupons', 'SAVE10')));
await expectDenied('العميل لا يسرد كل الأكواد', () => getDocs(collection(cust.db, 'coupons')));
await expectDenied('الزائر لا يقرأ الأكواد', () => getDoc(doc(guest.db, 'coupons', 'SAVE10')));
let cpn;
await expectOk('طلب بخصم 10% (95 → 9.5)', async () => { cpn = await placeOrder(cust.db, cust.uid, { ...otherCity, couponCode: 'SAVE10', discount: 9.5 }); });
await expectOk('عدد الاستخدام أصبح 1', async () => { const u = (await getDoc(doc(admin.db, 'coupons', 'SAVE10'))).data().uses; if (u !== 1) throw new Error('uses=' + u); });
await expectDenied('خصم أكبر من المستحق مرفوض', () => placeOrder(cust.db, cust.uid, { ...otherCity, couponCode: 'SAVE10', discount: 50 }));
await expectDenied('استخدام الكود بدون زيادة العداد مرفوض', () => placeOrder(cust.db, cust.uid, { ...otherCity, couponCode: 'SAVE10', discount: 9.5 }, { bumpCoupon: false }));
await expectDenied('زيادة العداد باثنين مرفوضة', () => placeOrder(cust.db, cust.uid, { ...otherCity, couponCode: 'SAVE10', discount: 9.5 }, { uses: 2 }));
await expectDenied('خصم بدون كود مرفوض', () => placeOrder(cust.db, cust.uid, { ...otherCity, discount: 10 }));
await expectDenied('كود منتهي مرفوض', () => placeOrder(cust.db, cust.uid, { ...otherCity, couponCode: 'OLD', discount: 9.5 }));
await expectDenied('العميل لا يغيّر عداد الكود بدون طلب', () => updateDoc(doc(cust.db, 'coupons', 'SAVE10'), { uses: 0, lastOrder: 'x' }));
await expectOk('FIX5 أول استخدام', () => placeOrder(cust.db, cust.uid, { ...otherCity, couponCode: 'FIX5', discount: 5 }));
await expectDenied('FIX5 بعد بلوغ الحد مرفوض', () => placeOrder(cust.db, cust.uid, { ...otherCity, couponCode: 'FIX5', discount: 5 }));
await expectDenied('المدير لا يضع إجمالياً يتجاهل الخصم', () => updateDoc(doc(admin.db, 'orders', cpn), { deliveryFee: 10, total: 105 }));
await expectOk('المدير يحدد التوصيل والإجمالي = 95 − 9.5 + 10', () => updateDoc(doc(admin.db, 'orders', cpn), { deliveryFee: 10, total: 95.5 }));

console.log('صور المنتجات');
await expectDenied('العميل لا يرفع صور منتجات', () => setDoc(doc(cust.db, 'productImages', 'i1'), { data: IMG, createdAt: 1 }));
await expectDenied('صورة SVG مرفوضة', () => setDoc(doc(admin.db, 'productImages', 'i1'), { data: 'data:image/svg+xml;base64,AAAA', createdAt: 1 }));
await expectOk('المدير يرفع صورة منتج', () => setDoc(doc(admin.db, 'productImages', 'i1'), { data: IMG, createdAt: 1 }));
await expectOk('الزائر يقرأ صورة المنتج', () => getDoc(doc(guest.db, 'productImages', 'i1')));
await expectDenied('لا تعديل للصور بعد رفعها', () => setDoc(doc(admin.db, 'productImages', 'i1'), { data: IMG, createdAt: 2 }));

console.log('المفضّلة');
await expectOk('العميل يحفظ مفضّلته', () => setDoc(doc(cust.db, 'favorites', cust.uid), { ids: ['p1'] }));
await expectDenied('العميل لا يقرأ مفضّلة غيره', () => getDoc(doc(cust2.db, 'favorites', cust.uid)));
await expectDenied('العميل لا يكتب مفضّلة غيره', () => setDoc(doc(cust2.db, 'favorites', cust.uid), { ids: [] }));
await expectDenied('أكثر من 200 منتج مرفوض', () => setDoc(doc(cust.db, 'favorites', cust.uid), { ids: Array.from({ length: 201 }, (_, i) => 'p' + i) }));

console.log('نبّهني لما يتوفر');
const ALERT = { uid: cust.uid, productId: 'p1', variantId: 'black', productName: 'حقيبة', variantName: 'أسود', name: 'عميل', phone: '0912345678', createdAt: 1 };
await expectOk('العميل يسجّل تنبيهاً', () => setDoc(doc(cust.db, 'stockAlerts', `${cust.uid}__p1__black`), ALERT));
await expectDenied('معرّف لا يطابق المستخدم مرفوض', () => setDoc(doc(cust.db, 'stockAlerts', 'x__p1__black'), ALERT));
await expectDenied('تنبيه باسم مستخدم آخر مرفوض', () => setDoc(doc(cust2.db, 'stockAlerts', `${cust2.uid}__p1__black`), ALERT));
await expectDenied('عميل آخر لا يقرأ التنبيه', () => getDoc(doc(cust2.db, 'stockAlerts', `${cust.uid}__p1__black`)));
await expectOk('الموظف يقرأ التنبيهات', () => getDocs(collection(staff.db, 'stockAlerts')));
await expectOk('العميل يلغي تنبيهه', () => deleteDoc(doc(cust.db, 'stockAlerts', `${cust.uid}__p1__black`)));

console.log('تعطيل طرق الدفع');
await expectOk('المدير يعطّل التحويل المصرفي', () => setDoc(doc(admin.db, 'settings', 'public'), { ...SETTINGS, payments: { cod: true, bank: false } }));
await expectDenied('طلب بتحويل مصرفي معطّل مرفوض', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { ...otherCity, payment: 'bank' })));
await expectOk('المدير يعطّل الدفع عند الاستلام ويفعّل التحويل', () => setDoc(doc(admin.db, 'settings', 'public'), { ...SETTINGS, payments: { cod: false, bank: true } }));
await expectDenied('طلب عند الاستلام معطّل مرفوض', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, otherCity)));

console.log(`\n${n - failed}/${n} ناجح`);
process.exit(failed ? 1 : 0);
