// اختبارات قواعد الأمان على محاكي Firebase المحلي فقط (مشروع demo-، لا يلمس الإنتاج)
// التشغيل: npm run test:rules
import { initializeApp } from 'firebase/app';
import { getAuth, connectAuthEmulator, createUserWithEmailAndPassword } from 'firebase/auth';
import {
  getFirestore, connectFirestoreEmulator, doc, getDoc, setDoc, updateDoc, deleteDoc, collection, runTransaction, getDocs, query, where, writeBatch, arrayUnion,
} from 'firebase/firestore';

const PROJECT = 'demo-talloubi';
const FS = 'http://127.0.0.1:8080';
let n = 0, failed = 0;

async function seed(path, fields) {
  // تجاوز القواعد في المحاكي فقط
  const val = (v) => typeof v === 'number' ? (Number.isInteger(v) ? { integerValue: v } : { doubleValue: v })
    : typeof v === 'boolean' ? { booleanValue: v } : v === null ? { nullValue: null }
    : Array.isArray(v) ? { arrayValue: { values: v.map(val) } }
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

// حدث في السجل الزمني باسم المستخدم الحالي
const ev = (uid, type, text = 'تحديث') => ({ at: Date.now(), type, text, by: uid, byName: 'اسم' });
const LINE = { productId: 'p1', variantId: 'black', name: 'حقيبة', variantName: 'أسود', price: 95, image: '', qty: 1, preorder: false };
// طلب صالح افتراضياً: طرابلس، توصيل 15، دفع عند الاستلام
const order = (uid, extra = {}) => {
  const qty = extra.qty ?? 1; delete extra.qty;
  const subtotal = 95 * qty;
  return {
    number: 'TL-261218-1234', uid, lines: [{ ...LINE, qty }], subtotal,
    delivery: { name: 'سارة علي', phone: '0912345678', city: 'طرابلس', address: 'حي الأندلس' },
    payment: 'cod', status: 'new', hasPreorder: false, createdAt: Date.now(),
    cityId: 'tripoli', deliveryFee: 15, total: subtotal + 15, paymentStatus: 'unpaid', transferRef: '', hasProof: false, couponCode: '', discount: 0,
    code: 'ABC234', history: [ev(uid, 'created', 'تم استلام الطلب')], ...extra,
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
const payer = await client('payer', 'p@test.ly');     // موظف بصلاحية التحويلات فقط
const mkt = await client('mkt', 'm@test.ly');         // موظف بصلاحية التسويق فقط
const care = await client('care', 'cc@test.ly');      // موظف بصلاحية العملاء والتقارير
const banned = await client('banned', 'b@test.ly');

const TEAM = (role, perms) => ({ email: 'x@x.ly', name: role, phone: '0910000000', city: 'طرابلس', cityId: null, role, ...(perms ? { perms } : {}) });
for (const [c, role, perms] of [[staff, 'staff'], [admin, 'admin'], [owner, 'owner'], [payer, 'staff', ['payments']], [mkt, 'staff', ['marketing']], [care, 'staff', ['customers', 'reports']]]) await seed(`users/${c.uid}`, TEAM(role, perms));
await seed(`users/${banned.uid}`, { ...TEAM('customer'), banned: true });
await seed('products/p1', { name: 'حقيبة', categoryId: 'bags', price: 95, active: true });
await seed('stock/p1__black', { qty: 100, lastOrder: null });

const PROFILE = { name: 'عميل تجريبي', phone: '0912345678', city: 'طرابلس', cityId: 'tripoli', role: 'customer' };
const IMG = 'data:image/jpeg;base64,' + 'A'.repeat(4000);
const upd = (c, id, data) => updateDoc(doc(c.db, 'orders', id), data);
const status = (c, id, st, extra = {}) => upd(c, id, { status: st, history: arrayUnion(ev(c.uid, 'status', st)), ...extra });

console.log('الكتالوج');
await expectOk('الزائر يقرأ المنتجات', () => getDoc(doc(guest.db, 'products', 'p1')));
await expectDenied('الزائر لا يعدّل المنتجات', () => setDoc(doc(guest.db, 'products', 'p1'), { name: 'x' }));
await expectDenied('العميل لا يعدّل المنتجات (ولا الأسعار)', () => updateDoc(doc(cust.db, 'products', 'p1'), { price: 1 }));
await expectDenied('الموظف (طلبات+مخزون) لا يعدّل المنتجات', () => setDoc(doc(staff.db, 'products', 'p1'), { name: 'x' }));
await expectDenied('موظف التسويق لا يعدّل المنتجات', () => updateDoc(doc(mkt.db, 'products', 'p1'), { price: 1 }));
await expectOk('المدير يعدّل المنتجات', () => updateDoc(doc(admin.db, 'products', 'p1'), { name: 'حقيبة' }));

console.log('الحسابات والأدوار (المالك فقط)');
await expectDenied('إنشاء ملف بدون هاتف مرفوض', () => setDoc(doc(cust.db, 'users', cust.uid), { email: 'c@test.ly', ...PROFILE, phone: '' }));
await expectOk('العميل ينشئ ملفه مع رقم إضافي وتاريخ التسجيل', () => setDoc(doc(cust.db, 'users', cust.uid), { email: 'c@test.ly', ...PROFILE, phone2: '0921111111', createdAt: Date.now() }));
await expectDenied('لا أحد ينشئ ملفه بدور admin', () => setDoc(doc(cust2.db, 'users', cust2.uid), { email: 'c2', ...PROFILE, role: 'admin' }));
await expectDenied('لا أحد ينشئ ملفه بصلاحيات', () => setDoc(doc(cust2.db, 'users', cust2.uid), { email: 'c2@test.ly', ...PROFILE, perms: ['orders'] }));
await expectOk('العميل الثاني ينشئ ملفه («مدينة أخرى»)', () => setDoc(doc(cust2.db, 'users', cust2.uid), { email: 'c2@test.ly', ...PROFILE, city: 'غات', cityId: null }));
await expectDenied('العميل لا يرفع صلاحيته', () => updateDoc(doc(cust.db, 'users', cust.uid), { role: 'owner' }));
await expectDenied('العميل لا يمنح نفسه صلاحيات', () => updateDoc(doc(cust.db, 'users', cust.uid), { perms: ['orders'] }));
await expectDenied('العميل لا يفك حظره', () => updateDoc(doc(banned.db, 'users', banned.uid), { banned: false }));
const ADDR = { id: 'a1', label: 'المنزل', name: 'سارة', phone: '0912345678', cityId: 'tripoli', city: 'طرابلس', address: 'حي الأندلس', notes: '' };
await expectOk('العميل يحفظ عناوينه والافتراضي', () => updateDoc(doc(cust.db, 'users', cust.uid), { addresses: [ADDR, { ...ADDR, id: 'a2' }], defaultAddress: 'a1' }));
await expectDenied('أكثر من 10 عناوين مرفوض', () => updateDoc(doc(cust.db, 'users', cust.uid), { addresses: Array.from({ length: 11 }, (_, i) => ({ ...ADDR, id: 'a' + i })) }));
await expectOk('العميل يعدّل اسمه وهاتفيه', () => updateDoc(doc(cust.db, 'users', cust.uid), { name: 'عميل جديد', phone: '0923456789', phone2: '' }));
await expectDenied('العميل لا يغيّر بريده في الملف', () => updateDoc(doc(cust.db, 'users', cust.uid), { email: 'z@z.ly' }));
await expectDenied('العميل لا يقرأ ملف غيره', () => getDoc(doc(cust.db, 'users', cust2.uid)));
await expectDenied('الموظف لا يغيّر الأدوار', () => updateDoc(doc(staff.db, 'users', cust2.uid), { role: 'staff' }));
await expectDenied('الموظف لا يرفع نفسه', () => updateDoc(doc(staff.db, 'users', staff.uid), { role: 'owner' }));
await expectDenied('الموظف لا يغيّر صلاحياته', () => updateDoc(doc(staff.db, 'users', staff.uid), { perms: ['orders', 'payments', 'settings'] }));
await expectDenied('المدير لا يعيّن موظفاً (المالك فقط)', () => updateDoc(doc(admin.db, 'users', cust2.uid), { role: 'staff' }));
await expectDenied('المدير لا يغيّر دور المالك', () => updateDoc(doc(admin.db, 'users', owner.uid), { role: 'customer' }));
await expectOk('المالك يعيّن مديراً بصلاحيات محددة', () => updateDoc(doc(owner.db, 'users', cust2.uid), { role: 'admin', perms: ['orders', 'products'] }));
await expectDenied('المدير المقيّد لا يعدّل الإعدادات', () => setDoc(doc(cust2.db, 'settings', 'public'), { a: 1 }));
await expectDenied('المالك لا يعيّن مالكاً آخر', () => updateDoc(doc(owner.db, 'users', cust2.uid), { role: 'owner' }));
await expectDenied('المالك لا يحذف حساباً', () => deleteDoc(doc(owner.db, 'users', cust2.uid)));
await expectOk('المالك يسحب الصلاحيات ويعيده عميلاً', () => updateDoc(doc(owner.db, 'users', cust2.uid), { role: 'customer', perms: [] }));
await expectOk('صلاحية العملاء تقرأ بيانات العملاء', () => getDoc(doc(care.db, 'users', cust.uid)));
await expectDenied('الموظف بدون صلاحية العملاء لا يقرأها', () => getDoc(doc(staff.db, 'users', cust.uid)));
await expectOk('صلاحية العملاء تحظر عميلاً', () => updateDoc(doc(care.db, 'users', cust2.uid), { banned: true }));
await expectOk('… وتفك الحظر', () => updateDoc(doc(care.db, 'users', cust2.uid), { banned: false }));
await expectDenied('صلاحية العملاء لا تحظر موظفاً', () => updateDoc(doc(care.db, 'users', staff.uid), { banned: true }));
await expectDenied('صلاحية العملاء لا تغيّر الأدوار', () => updateDoc(doc(care.db, 'users', cust2.uid), { role: 'staff' }));
await expectDenied('صلاحية العملاء لا تعدّل بيانات العميل', () => updateDoc(doc(care.db, 'users', cust2.uid), { phone: '0911111111' }));

console.log('ملاحظات الإدارة على العملاء');
const NOTE = (uid) => ({ note: 'عميل مميز', updatedAt: Date.now(), by: uid, byName: 'اسم' });
await expectOk('صلاحية العملاء تكتب ملاحظة', () => setDoc(doc(care.db, 'customerNotes', cust.uid), NOTE(care.uid)));
await expectDenied('ملاحظة باسم شخص آخر مرفوضة', () => setDoc(doc(care.db, 'customerNotes', cust.uid), NOTE(admin.uid)));
await expectDenied('العميل لا يقرأ الملاحظة عنه', () => getDoc(doc(cust.db, 'customerNotes', cust.uid)));
await expectDenied('الموظف بدون صلاحية العملاء لا يقرأ الملاحظات', () => getDoc(doc(staff.db, 'customerNotes', cust.uid)));

console.log('إعدادات المتجر وبيانات البنك');
const SETTINGS = {
  payments: { cod: true, bank: true }, contact: { whatsapp: '218910000000', instagram: '', facebook: '', tiktok: '' },
  about: '', deliveryNote: '', pages: { privacy: '', terms: '', returns: '', faq: '' }, faqs: [], home: { title: '', subtitle: '' },
};
await expectDenied('العميل لا يعدّل إعدادات المتجر', () => setDoc(doc(cust.db, 'settings', 'public'), SETTINGS));
await expectDenied('الموظف لا يعدّل إعدادات المتجر', () => setDoc(doc(staff.db, 'settings', 'public'), SETTINGS));
await expectDenied('رابط تواصل غير https مرفوض', () => setDoc(doc(admin.db, 'settings', 'public'), { ...SETTINGS, contact: { ...SETTINGS.contact, instagram: 'javascript:alert(1)' } }));
await expectOk('المدير يحفظ الإعدادات', () => setDoc(doc(admin.db, 'settings', 'public'), SETTINGS));
await expectOk('التسويق يعدّل الأسئلة الشائعة ونص الرئيسية', () => setDoc(doc(mkt.db, 'settings', 'public'), { ...SETTINGS, faqs: [{ q: 'سؤال؟', a: 'جواب' }], home: { title: 'عنوان', subtitle: 'نص' } }));
await expectDenied('التسويق لا يغيّر طرق الدفع', () => setDoc(doc(mkt.db, 'settings', 'public'), { ...SETTINGS, payments: { cod: false, bank: true } }));
await expectDenied('التسويق لا يغيّر رقم واتساب', () => setDoc(doc(mkt.db, 'settings', 'public'), { ...SETTINGS, contact: { ...SETTINGS.contact, whatsapp: '218900000000' } }));
await expectDenied('أكثر من 50 سؤالاً مرفوض', () => setDoc(doc(admin.db, 'settings', 'public'), { ...SETTINGS, faqs: Array.from({ length: 51 }, () => ({ q: 'س', a: 'ج' })) }));
await expectOk('الزائر يقرأ الإعدادات العامة', () => getDoc(doc(guest.db, 'settings', 'public')));
const BANK = { bankName: 'مصرف', accountName: 'صاحب الحساب', accountNumber: '123', iban: '', instructions: '' };
await expectDenied('العميل لا يعدّل بيانات البنك', () => setDoc(doc(cust.db, 'settings', 'bank'), BANK));
await expectDenied('موظف التحويلات لا يعدّل بيانات البنك', () => setDoc(doc(payer.db, 'settings', 'bank'), BANK));
await expectDenied('المدير لا يعدّل بيانات البنك (المالك فقط)', () => setDoc(doc(admin.db, 'settings', 'bank'), BANK));
await expectOk('المالك يحفظ بيانات البنك', () => setDoc(doc(owner.db, 'settings', 'bank'), BANK));
await expectOk('العميل المسجّل يقرأ بيانات البنك', () => getDoc(doc(cust.db, 'settings', 'bank')));
await expectDenied('الزائر لا يقرأ بيانات البنك', () => getDoc(doc(guest.db, 'settings', 'bank')));

console.log('مدن التوصيل والإعلانات');
await expectDenied('العميل لا يضيف مدينة', () => setDoc(doc(cust.db, 'cities', 'x'), { name: 'مدينة', fee: 1, active: true, order: 1 }));
await expectDenied('موظف التسويق لا يضيف مدينة', () => setDoc(doc(mkt.db, 'cities', 'x'), { name: 'مدينة', fee: 1, active: true, order: 1 }));
await expectDenied('سعر توصيل سالب مرفوض', () => setDoc(doc(admin.db, 'cities', 'x'), { name: 'مدينة', fee: -5, active: true, order: 1 }));
await expectOk('المدير يضيف طرابلس بسعر 15', () => setDoc(doc(admin.db, 'cities', 'tripoli'), { name: 'طرابلس', fee: 15, active: true, order: 1 }));
await expectOk('المدير يضيف مدينة معطّلة', () => setDoc(doc(admin.db, 'cities', 'sabha'), { name: 'سبها', fee: 40, active: false, order: 2 }));
const AD = { title: 'وصل حديثاً', description: '', image: IMG, buttonText: 'تسوّق', link: '/shop', productId: '', active: true, order: 1, startAt: null, endAt: null, createdAt: Date.now() };
await expectDenied('الموظف لا ينشئ إعلاناً', () => setDoc(doc(staff.db, 'ads', 'a1'), AD));
await expectDenied('رابط javascript: مرفوض', () => setDoc(doc(admin.db, 'ads', 'a1'), { ...AD, link: 'javascript:alert(1)' }));
await expectOk('موظف التسويق ينشئ إعلاناً', () => setDoc(doc(mkt.db, 'ads', 'a1'), AD));
await expectOk('الزائر يستعلم عن الإعلانات المفعّلة', () => getDocs(query(collection(guest.db, 'ads'), where('active', '==', true))));

console.log('إنشاء الطلبات (كود + سجل زمني + منع التكرار)');
let cid, otherId, bankId;
await expectDenied('الزائر لا يطلب بدون حساب', () => setDoc(doc(collection(guest.db, 'orders')), order(null)));
await expectOk('العميل يطلب (طرابلس +15) وينقص المخزون', async () => { cid = await placeOrder(cust.db, cust.uid, { qty: 2 }); });
await expectOk('المخزون أصبح 98', async () => { const q = (await getDoc(doc(guest.db, 'stock', 'p1__black'))).data().qty; if (q !== 98) throw new Error('qty=' + q); });
await expectOk('قراءة معرّف طلب غير موجود (للتحقق من التكرار)', () => getDoc(doc(cust.db, 'orders', 'not-yet-created')));
await expectDenied('طلب بدون كود مرفوض', () => { const o = order(cust.uid); delete o.code; return setDoc(doc(collection(cust.db, 'orders')), o); });
await expectDenied('كود بصيغة خاطئة مرفوض', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { code: 'abc' })));
await expectDenied('طلب بدون سجل زمني مرفوض', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { history: [] })));
await expectDenied('سجل يبدأ بحدث غير «created» مرفوض', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { history: [ev(cust.uid, 'payment')] })));
await expectDenied('حدث باسم مستخدم آخر مرفوض', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { history: [ev(admin.uid, 'created')] })));
await expectDenied('العميل المحظور لا يطلب', () => setDoc(doc(collection(banned.db, 'orders')), order(banned.uid)));
await expectDenied('سعر توصيل مختلف عن سعر المدينة مرفوض', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { deliveryFee: 5, total: 100 })));
await expectDenied('إجمالي غير مطابق مرفوض', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { total: 1 })));
await expectDenied('مدينة معطّلة مرفوضة', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { cityId: 'sabha', deliveryFee: 40, total: 135, delivery: { ...order(null).delivery, city: 'سبها' } })));
await expectOk('«مدينة أخرى» بدون سعر توصيل', async () => { otherId = await placeOrder(cust.db, cust.uid, otherCity); });
await expectOk('طلب بتحويل مصرفي يُنشأ «بانتظار إثبات التحويل»', async () => { bankId = await placeOrder(cust.db, cust.uid, { payment: 'bank', transferRef: '' }); });
await expectDenied('لا يُنشأ طلب «قيد المراجعة» مباشرة', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { payment: 'bank', paymentStatus: 'pending_review', transferRef: 'T' })));
await expectDenied('العميل لا ينشئ طلباً «مدفوعاً»', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { payment: 'bank', paymentStatus: 'paid' })));
await expectDenied('لا يُقبل طلب بحالة «وصل»', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { status: 'delivered' })));
await expectDenied('لا يُنشأ طلب باسم مستخدم آخر', () => setDoc(doc(collection(cust.db, 'orders')), order(cust2.uid)));
await expectDenied('لا يمكن إنقاص المخزون بدون طلب', () => updateDoc(doc(cust.db, 'stock', 'p1__black'), { qty: 0, lastOrder: 'fake' }));
await expectOk('العميل يقرأ طلبه', () => getDoc(doc(cust.db, 'orders', cid)));
await expectOk('العميل يستعلم عن طلباته فقط', () => getDocs(query(collection(cust.db, 'orders'), where('uid', '==', cust.uid))));
await expectDenied('العميل لا يقرأ طلب غيره', () => getDoc(doc(cust2.db, 'orders', cid)));
await expectDenied('الزائر لا يقرأ الطلبات', () => getDoc(doc(guest.db, 'orders', cid)));
await expectDenied('موظف التسويق لا يقرأ الطلبات', () => getDocs(collection(mkt.db, 'orders')));
await expectOk('صلاحية العملاء/التقارير تقرأ الطلبات', () => getDocs(collection(care.db, 'orders')));

console.log('العميل لا يلغي ولا يغيّر الحالة');
await expectDenied('العميل لا يغيّر حالة طلبه', () => status(cust, cid, 'delivered'));
await expectDenied('العميل لا يلغي طلبه مباشرة', () => upd(cust, cid, { status: 'cancelled', restocked: false, cancelledBy: 'customer', history: arrayUnion(ev(cust.uid, 'cancel')) }));
await expectDenied('العميل لا يغيّر سعر التوصيل', () => upd(cust, otherId, { deliveryFee: 0, total: 95 }));
await expectDenied('العميل لا يضيف أحداثاً للسجل', () => upd(cust, cid, { history: arrayUnion(ev(cust.uid, 'note')) }));

console.log('إثبات التحويل (إجباري) ومراجعته');
const sendProof = (c, id, patch = {}) => {
  const b = writeBatch(c.db);
  b.set(doc(c.db, 'paymentProofs', id), { uid: c.uid, image: IMG, createdAt: Date.now() });
  b.update(doc(c.db, 'orders', id), { transferRef: 'TRX-1', hasProof: true, paymentStatus: 'pending_review', history: arrayUnion(ev(c.uid, 'proof', 'أُرسل إثبات التحويل')), ...patch });
  return b.commit();
};
const pay = (c, id, ps, extra = {}) => upd(c, id, { paymentStatus: ps, history: arrayUnion(ev(c.uid, 'payment', ps)), ...extra });
const paid = (c, id, extra = {}) => pay(c, id, 'paid', { paymentNote: '', paidAt: Date.now(), paidBy: c.uid, paidByName: 'اسم', ...extra });
await expectDenied('العميل لا يؤكد وصول الحوالة بنفسه', () => pay(cust, bankId, 'paid'));
await expectDenied('رقم الحوالة وحده بدون صورة مرفوض', () => upd(cust, bankId, { transferRef: 'T1', paymentStatus: 'pending_review', history: arrayUnion(ev(cust.uid, 'proof')) }));
await expectDenied('hasProof=true بدون صورة فعلية مرفوض', () => upd(cust, bankId, { hasProof: true, paymentStatus: 'pending_review', history: arrayUnion(ev(cust.uid, 'proof')) }));
await expectDenied('الإثبات بدون حدث في السجل مرفوض', () => sendProof(cust, bankId, { history: arrayUnion() }));
await expectDenied('العميل لا يرسل إثباتاً لطلب غيره', () => sendProof(cust2, bankId));
await expectDenied('العميل لا يرسل إثباتاً لطلب «عند الاستلام»', () => sendProof(cust, cid));
await expectDenied('العميل لا يعدّل المجموع مع الإثبات', () => sendProof(cust, bankId, { subtotal: 1 }));
await expectOk('العميل يرسل صورة الإثبات (+ رقم الحوالة اختياري)', () => sendProof(cust, bankId));
await expectDenied('الموظف (طلبات) لا يقرأ الإثبات', () => getDoc(doc(staff.db, 'paymentProofs', bankId)));
await expectDenied('الموظف (طلبات) لا يقبل الدفع', () => paid(staff, bankId));
await expectOk('موظف التحويلات يقرأ الإثبات', () => getDoc(doc(payer.db, 'paymentProofs', bankId)));
await expectDenied('موظف التحويلات لا يغيّر حالة الطلب إلى «قيد التجهيز»', () => upd(payer, bankId, { status: 'preparing', history: arrayUnion(ev(payer.uid, 'payment')) }));
await expectDenied('تأكيد الدفع باسم شخص آخر مرفوض', () => paid(payer, bankId, { paidBy: admin.uid }));
await expectDenied('تأكيد الدفع بدون وقت التأكيد مرفوض', () => pay(payer, bankId, 'paid', { paidBy: payer.uid, paidByName: 'x' }));
await expectDenied('تأكيد الدفع بدون حدث في السجل مرفوض', () => upd(payer, bankId, { paymentStatus: 'paid', paidAt: Date.now(), paidBy: payer.uid, paidByName: 'x' }));
await expectOk('موظف التحويلات يرفض الإثبات مع السبب', () => pay(payer, bankId, 'rejected', { paymentNote: 'المبلغ غير مطابق' }));
await expectOk('العميل يعيد الإرسال بعد الرفض', () => sendProof(cust, bankId));
await expectOk('موظف التحويلات يؤكد الدفع (يُسجَّل اسمه ووقته) والطلب يصبح «تم التأكيد»', () => paid(payer, bankId, { status: 'confirmed' }));
await expectDenied('العميل لا يعدّل الدفع بعد قبوله', () => sendProof(cust, bankId));
await expectDenied('حالة دفع غير معروفة مرفوضة', () => pay(admin, bankId, 'free'));

console.log('السجل الزمني: إضافة فقط');
await expectDenied('لا يُحذف السجل', () => upd(staff, cid, { status: 'confirmed', history: [] }));
await expectDenied('لا يُعدَّل حدث سابق', async () => { const o = (await getDoc(doc(staff.db, 'orders', cid))).data(); await upd(staff, cid, { status: 'confirmed', history: [{ ...o.history[0], text: 'مزوّر' }, ev(staff.uid, 'status')] }); });
await expectDenied('لا يُضاف حدثان معاً', async () => { const o = (await getDoc(doc(staff.db, 'orders', cid))).data(); await upd(staff, cid, { status: 'confirmed', history: [...o.history, ev(staff.uid, 'status'), ev(staff.uid, 'status')] }); });
await expectDenied('تغيير الحالة بدون حدث مرفوض', () => upd(staff, cid, { status: 'confirmed' }));
await expectOk('الموظف يغيّر الحالة مع حدث باسمه', () => status(staff, cid, 'confirmed'));
await expectOk('… «جاهز للشحن»', () => status(staff, cid, 'ready'));
await expectDenied('الموظف لا يعدّل محتوى الطلب', () => upd(staff, cid, { subtotal: 1 }));
await expectDenied('الموظف لا يغيّر حالة الدفع', () => pay(staff, cid, 'paid'));

console.log('سعر التوصيل لـ«مدينة أخرى»');
const fee = (c, id, f, t) => upd(c, id, { deliveryFee: f, total: t, history: arrayUnion(ev(c.uid, 'fee')) });
await expectDenied('موظف التحويلات لا يحدد سعر التوصيل', () => fee(payer, otherId, 30, 125));
await expectDenied('إجمالي غير مطابق مرفوض', () => fee(admin, otherId, 30, 10));
await expectOk('صلاحية الطلبات تحدد التوصيل 30 والإجمالي 125', () => fee(staff, otherId, 30, 125));

console.log('الإلغاء (الإدارة فقط ومع السبب) والحذف');
const stockQty = async () => (await getDoc(doc(guest.db, 'stock', 'p1__black'))).data().qty;
let x1;
await expectOk('طلب للإلغاء', async () => { x1 = await placeOrder(cust.db, cust.uid, { ...otherCity, qty: 3 }); });
const cancel = (c, id, reason, extra = {}) => upd(c, id, { status: 'cancelled', restocked: true, cancelledBy: 'admin', cancelReason: reason, history: arrayUnion(ev(c.uid, 'cancel', 'أُلغي')), ...extra });
await expectDenied('الإلغاء بدون سبب مرفوض', () => cancel(staff, x1, ''));
await expectDenied('الإلغاء باسم العميل مرفوض', () => cancel(staff, x1, 'طلب العميل', { cancelledBy: 'customer' }));
let before;
await expectOk('الموظف يلغي مع السبب ويعيد المخزون في معاملة واحدة', async () => {
  before = await stockQty();
  await runTransaction(staff.db, async (tx) => {
    const s = doc(staff.db, 'stock', 'p1__black'); const q = (await tx.get(s)).data().qty;
    tx.update(s, { qty: q + 3, lastOrder: null });
    tx.update(doc(staff.db, 'orders', x1), { status: 'cancelled', restocked: true, cancelledBy: 'admin', cancelReason: 'طلب العميل عبر واتساب', history: arrayUnion(ev(staff.uid, 'cancel', 'أُلغي')) });
  });
  if (await stockQty() !== before + 3) throw new Error('stock not restored');
});
await expectDenied('لا رجوع عن الإلغاء', () => status(staff, x1, 'new'));
await expectDenied('الموظف لا يحذف الطلبات', () => deleteDoc(doc(staff.db, 'orders', x1)));
await expectOk('المدير يحذف طلباً', () => deleteDoc(doc(admin.db, 'orders', x1)));

console.log('التقييمات بعد الاستلام فقط');
const REV = (c, id, x = {}) => setDoc(doc(c.db, 'reviews', `${id}_0`), { uid: c.uid, name: 'سارة', orderId: id, productId: 'p1', rating: 5, text: 'ممتاز', createdAt: Date.now(), ...x });
await expectDenied('لا تقييم قبل الاستلام', () => REV(cust, cid));
await expectOk('الطلب «تم الاستلام»', async () => { await status(staff, cid, 'shipping'); await status(staff, cid, 'delivered'); });
await expectDenied('لا يقيّم طلب غيره', () => REV(cust2, cid));
await expectDenied('منتج لا يطابق سطر الطلب مرفوض', () => REV(cust, cid, { productId: 'p2' }));
await expectDenied('تقييم 6 نجوم مرفوض', () => REV(cust, cid, { rating: 6 }));
await expectDenied('سطر غير موجود مرفوض', () => setDoc(doc(cust.db, 'reviews', `${cid}_3`), { uid: cust.uid, name: 'س', orderId: cid, productId: 'p1', rating: 5, text: '', createdAt: 1 }));
await expectDenied('لا يُلغى طلب مستلم', () => cancel(staff, cid, 'سبب'));
await expectOk('العميل يقيّم بعد الاستلام', () => REV(cust, cid));
await expectOk('العميل يعدّل تقييمه', () => updateDoc(doc(cust.db, 'reviews', `${cid}_0`), { rating: 4, text: 'جيد', createdAt: Date.now() }));
await expectOk('الزائر يقرأ التقييمات', () => getDocs(query(collection(guest.db, 'reviews'), where('productId', '==', 'p1'))));
await expectDenied('عميل آخر لا يحذف التقييم', () => deleteDoc(doc(cust2.db, 'reviews', `${cid}_0`)));

console.log('الإشعارات');
const NOTIF = (uid, x = {}) => ({ uid, title: 'تم تأكيد طلبك', body: '', link: '/orders/x', type: 'order', read: false, createdAt: Date.now(), ...x });
let nid;
await expectOk('العميل ينشئ إشعار «استلمنا طلبك» لنفسه', async () => { const r = doc(collection(cust.db, 'notifications')); await setDoc(r, NOTIF(cust.uid)); nid = r.id; });
await expectDenied('العميل لا يرسل إشعاراً لغيره', () => setDoc(doc(collection(cust.db, 'notifications')), NOTIF(cust2.uid)));
await expectDenied('العميل لا ينشئ إشعاراً تسويقياً', () => setDoc(doc(collection(cust.db, 'notifications')), NOTIF(cust.uid, { type: 'promo' })));
await expectDenied('رابط خارجي في الإشعار مرفوض', () => setDoc(doc(collection(staff.db, 'notifications')), NOTIF(cust.uid, { link: 'https://evil.example' })));
await expectOk('الموظف يرسل إشعار تحديث الطلب', () => setDoc(doc(collection(staff.db, 'notifications')), NOTIF(cust.uid)));
await expectOk('العميل يقرأ إشعاراته', () => getDocs(query(collection(cust.db, 'notifications'), where('uid', '==', cust.uid))));
await expectDenied('عميل آخر لا يقرأ إشعاراته', () => getDoc(doc(cust2.db, 'notifications', nid)));
await expectOk('العميل يميّز إشعاراً كمقروء', () => updateDoc(doc(cust.db, 'notifications', nid), { read: true }));
await expectDenied('العميل لا يغيّر نص الإشعار', () => updateDoc(doc(cust.db, 'notifications', nid), { title: 'x' }));

console.log('الإشعار الخاص للعميل');
const MSG = (uid, x = {}) => NOTIF(uid, { type: 'message', title: 'مبروك، حصلت على كود خصم', body: 'استخدمه في طلبك القادم', link: '', code: 'WIN10', ...x });
let mid;
await expectOk('صلاحية العملاء ترسل إشعاراً خاصاً مع كود', async () => { const r = doc(collection(care.db, 'notifications')); await setDoc(r, MSG(cust.uid)); mid = r.id; });
await expectOk('صلاحية التسويق ترسل إشعاراً خاصاً بدون كود', () => { const { code, ...m } = MSG(cust.uid); return setDoc(doc(collection(mkt.db, 'notifications')), m); });
await expectOk('المدير يرسل إشعاراً خاصاً', () => setDoc(doc(collection(admin.db, 'notifications')), MSG(cust.uid)));
await expectDenied('موظف الطلبات فقط لا يرسل إشعاراً خاصاً', () => setDoc(doc(collection(staff.db, 'notifications')), MSG(cust.uid)));
await expectDenied('موظف التحويلات فقط لا يرسل إشعاراً خاصاً', () => setDoc(doc(collection(payer.db, 'notifications')), MSG(cust.uid)));
await expectDenied('العميل لا يرسل إشعاراً خاصاً لنفسه', () => setDoc(doc(collection(cust.db, 'notifications')), MSG(cust.uid)));
await expectDenied('العميل لا يرسل إشعاراً خاصاً لغيره', () => setDoc(doc(collection(cust.db, 'notifications')), MSG(cust2.uid)));
await expectDenied('الكود مسموح في الإشعار الخاص فقط', () => setDoc(doc(collection(staff.db, 'notifications')), NOTIF(cust.uid, { code: 'WIN10' })));
await expectDenied('كود بصيغة غير صالحة مرفوض', () => setDoc(doc(collection(care.db, 'notifications')), MSG(cust.uid, { code: 'win 10!' })));
await expectDenied('رابط خارجي في الإشعار الخاص مرفوض', () => setDoc(doc(collection(care.db, 'notifications')), MSG(cust.uid, { link: 'https://evil.example' })));
await expectOk('العميل يقرأ إشعاره الخاص', () => getDoc(doc(cust.db, 'notifications', mid)));
await expectDenied('عميل آخر لا يقرأ الإشعار الخاص', () => getDoc(doc(cust2.db, 'notifications', mid)));
await expectOk('صلاحية العملاء ترى الإشعارات الخاصة للعميل وحالة قراءتها', () => getDocs(query(collection(care.db, 'notifications'), where('uid', '==', cust.uid), where('type', '==', 'message'))));
await expectDenied('صلاحية العملاء لا ترى إشعارات الطلبات الأخرى', () => getDocs(query(collection(care.db, 'notifications'), where('uid', '==', cust.uid))));
await expectDenied('موظف الطلبات لا يرى الإشعارات الخاصة', () => getDocs(query(collection(staff.db, 'notifications'), where('uid', '==', cust.uid), where('type', '==', 'message'))));
await expectOk('العميل يميّز الإشعار الخاص كمقروء', () => updateDoc(doc(cust.db, 'notifications', mid), { read: true }));
await expectDenied('العميل لا يحذف الكود من الإشعار الخاص', () => updateDoc(doc(cust.db, 'notifications', mid), { code: 'FREE100' }));
const BC = (uid, x = {}) => ({ title: 'عرض الأسبوع', body: 'خصم 10%', link: '/shop', type: 'promo', at: Date.now(), active: true, createdBy: uid, ...x });
await expectDenied('العميل لا ينشئ إشعاراً عاماً', () => setDoc(doc(cust.db, 'broadcasts', 'b1'), BC(cust.uid)));
await expectDenied('الموظف بدون التسويق لا ينشئه', () => setDoc(doc(staff.db, 'broadcasts', 'b1'), BC(staff.uid)));
await expectOk('التسويق ينشئ إشعاراً عاماً مجدولاً', () => setDoc(doc(mkt.db, 'broadcasts', 'b1'), BC(mkt.uid)));
await expectOk('التسويق ينشئ إشعاراً موقوفاً', () => setDoc(doc(mkt.db, 'broadcasts', 'b2'), BC(mkt.uid, { active: false })));
await expectOk('العميل يقرأ الإشعارات المفعّلة', () => getDocs(query(collection(cust.db, 'broadcasts'), where('active', '==', true))));
await expectDenied('العميل لا يقرأ الموقوفة', () => getDoc(doc(cust.db, 'broadcasts', 'b2')));
await expectDenied('الزائر لا يقرأ الإشعارات', () => getDocs(query(collection(guest.db, 'broadcasts'), where('active', '==', true))));

console.log('سجل النشاط');
const AUD = (uid, x = {}) => ({ at: Date.now(), uid, name: 'اسم', action: 'تغيير حالة', target: 'طلب', details: '', ...x });
let aid;
await expectOk('الموظف يسجّل نشاطه باسمه', async () => { const r = doc(collection(staff.db, 'auditLog')); await setDoc(r, AUD(staff.uid)); aid = r.id; });
await expectDenied('لا يسجّل باسم غيره', () => setDoc(doc(collection(staff.db, 'auditLog')), AUD(admin.uid)));
await expectDenied('العميل لا يكتب في السجل', () => setDoc(doc(collection(cust.db, 'auditLog')), AUD(cust.uid)));
await expectDenied('الموظف بدون التقارير لا يقرأ السجل', () => getDocs(collection(staff.db, 'auditLog')));
await expectOk('صلاحية التقارير تقرأ السجل', () => getDocs(collection(care.db, 'auditLog')));
await expectDenied('لا تعديل للسجل حتى للمالك', () => updateDoc(doc(owner.db, 'auditLog', aid), { action: 'x' }));
await expectDenied('لا حذف من السجل حتى للمالك', () => deleteDoc(doc(owner.db, 'auditLog', aid)));

console.log('المالك: نسخ احتياطي واستعادة');
await expectOk('المالك يقرأ كل المجموعات', async () => { for (const c of ['orders', 'users', 'paymentProofs', 'customerNotes', 'notifications', 'stock', 'favorites', 'coupons']) await getDocs(collection(owner.db, c)); });
await expectOk('المالك يستعيد مستنداً كما هو', async () => { const o = (await getDoc(doc(owner.db, 'orders', cid))).data(); await setDoc(doc(owner.db, 'orders', cid), o); });
await expectOk('المالك يستعيد مستخدماً', async () => { const u = (await getDoc(doc(owner.db, 'users', cust.uid))).data(); await setDoc(doc(owner.db, 'users', cust.uid), u); });
await expectDenied('المدير لا يقرأ كل المستخدمين بدون صلاحية العملاء (مقيّد)', async () => {
  await updateDoc(doc(owner.db, 'users', cust2.uid), { role: 'admin', perms: ['orders'] });
  await getDocs(collection(cust2.db, 'users'));
});
await expectOk('إعادة العميل الثاني لعميل', () => updateDoc(doc(owner.db, 'users', cust2.uid), { role: 'customer', perms: [] }));

console.log('أكواد الخصم');
const COUPON = { code: 'SAVE10', type: 'percent', value: 10, active: true, minSubtotal: 0, startAt: null, endAt: null, maxUses: 0, uses: 0, lastOrder: null };
await expectDenied('العميل لا ينشئ كود خصم', () => setDoc(doc(cust.db, 'coupons', 'SAVE10'), COUPON));
await expectDenied('الموظف لا ينشئ كود خصم', () => setDoc(doc(staff.db, 'coupons', 'SAVE10'), COUPON));
await expectOk('التسويق ينشئ SAVE10 (10%)', () => setDoc(doc(mkt.db, 'coupons', 'SAVE10'), COUPON));
await expectOk('المدير ينشئ FIX5 (حد استخدام 1)', () => setDoc(doc(admin.db, 'coupons', 'FIX5'), { ...COUPON, code: 'FIX5', type: 'fixed', value: 5, maxUses: 1 }));
await expectDenied('العميل لا يسرد كل الأكواد', () => getDocs(collection(cust.db, 'coupons')));
await expectOk('طلب بخصم 10%', () => placeOrder(cust.db, cust.uid, { ...otherCity, couponCode: 'SAVE10', discount: 9.5 }));
await expectDenied('خصم أكبر من المستحق مرفوض', () => placeOrder(cust.db, cust.uid, { ...otherCity, couponCode: 'SAVE10', discount: 50 }));
await expectDenied('استخدام الكود بدون زيادة العداد مرفوض', () => placeOrder(cust.db, cust.uid, { ...otherCity, couponCode: 'SAVE10', discount: 9.5 }, { bumpCoupon: false }));
await expectOk('FIX5 أول استخدام', () => placeOrder(cust.db, cust.uid, { ...otherCity, couponCode: 'FIX5', discount: 5 }));
await expectDenied('FIX5 بعد بلوغ الحد مرفوض', () => placeOrder(cust.db, cust.uid, { ...otherCity, couponCode: 'FIX5', discount: 5 }));

console.log('صور المنتجات والمفضّلة والتنبيهات');
await expectDenied('العميل لا يرفع صور منتجات', () => setDoc(doc(cust.db, 'productImages', 'i1'), { data: IMG, createdAt: 1 }));
await expectOk('المدير يرفع صورة منتج', () => setDoc(doc(admin.db, 'productImages', 'i1'), { data: IMG, createdAt: 1 }));
await expectOk('العميل يحفظ مفضّلته', () => setDoc(doc(cust.db, 'favorites', cust.uid), { ids: ['p1'] }));
await expectDenied('العميل لا يقرأ مفضّلة غيره', () => getDoc(doc(cust2.db, 'favorites', cust.uid)));
const ALERT = { uid: cust.uid, productId: 'p1', variantId: 'black', productName: 'حقيبة', variantName: 'أسود', name: 'عميل', phone: '0912345678', createdAt: 1 };
await expectOk('العميل يسجّل تنبيه توفر', () => setDoc(doc(cust.db, 'stockAlerts', `${cust.uid}__p1__black`), ALERT));
await expectOk('الموظف (مخزون) يقرأ التنبيهات', () => getDocs(collection(staff.db, 'stockAlerts')));
await expectDenied('موظف التسويق لا يقرأ التنبيهات', () => getDocs(collection(mkt.db, 'stockAlerts')));

console.log('تعطيل طرق الدفع');
await expectOk('المدير يعطّل التحويل المصرفي', () => setDoc(doc(admin.db, 'settings', 'public'), { ...SETTINGS, payments: { cod: true, bank: false } }));
await expectDenied('طلب بتحويل مصرفي معطّل مرفوض', () => setDoc(doc(collection(cust.db, 'orders')), order(cust.uid, { ...otherCity, payment: 'bank' })));

console.log(`\n${n - failed}/${n} ناجح`);
process.exit(failed ? 1 : 0);
