import { describe, expect, it } from 'vitest';
import {
  stageVoice,
  can, canReview, complementProducts, couponDiscount, customerStatus, filterOrders, financeReport, invoiceAvailable, makeEvent, makeOrderCode,
  normalizeCode, orderStage, orderTotal, paymentLabel, permsOf, ratingSummary, salesStats, searchCities, similarProducts, stageCounts, validateAddress,
} from './logic';
import type { CartLine, City, Coupon, Order, Product } from './types';

const NOW = new Date(2026, 5, 15, 12).getTime();
const coupon = (c: Partial<Coupon> = {}): Coupon => ({
  code: 'SAVE10', type: 'percent', value: 10, active: true, minSubtotal: 0, startAt: null, endAt: null, maxUses: 0, uses: 0, lastOrder: '', ...c,
} as Coupon);
const order = (o: Partial<Order> = {}): Order => ({
  id: 'o', number: '1', uid: 'u', subtotal: 100, payment: 'cod', status: 'new', hasPreorder: false, createdAt: NOW,
  delivery: { name: 'ع', phone: '0910000000', city: 'طرابلس', address: 'x' },
  lines: [{ productId: 'p1', variantId: 'v1', name: 'دفتر', variantName: 'أحمر', price: 50, image: '', qty: 2, preorder: false }],
  ...o,
});

describe('أكواد الخصم', () => {
  it('توحيد الكود', () => {
    expect(normalizeCode('  save-10 ع!')).toBe('SAVE-10');
    expect(normalizeCode('a'.repeat(40))).toHaveLength(24);
  });
  it('نسبة مئوية ومبلغ ثابت لا يتجاوز المجموع', () => {
    expect(couponDiscount(coupon(), 95, NOW)).toEqual({ discount: 9.5 });
    expect(couponDiscount(coupon({ value: 33 }), 10.1, NOW).discount).toBe(3.33);
    expect(couponDiscount(coupon({ type: 'fixed', value: 20 }), 15, NOW)).toEqual({ discount: 15 });
    expect(couponDiscount(coupon({ type: 'fixed', value: 20 }), 50, NOW)).toEqual({ discount: 20 });
  });
  it('يرفض الكود غير المفعّل أو المنتهي أو المستنفد أو تحت الحد الأدنى', () => {
    expect(couponDiscount(null, 50, NOW).error).toBeTruthy();
    expect(couponDiscount(coupon({ active: false }), 50, NOW).error).toMatch('غير مفعّل');
    expect(couponDiscount(coupon({ startAt: NOW + 1000 }), 50, NOW).error).toMatch('لم يبدأ');
    expect(couponDiscount(coupon({ endAt: NOW - 1000 }), 50, NOW).error).toMatch('انتهت صلاحية');
    expect(couponDiscount(coupon({ maxUses: 3, uses: 3 }), 50, NOW).error).toMatch('استخدامات');
    expect(couponDiscount(coupon({ minSubtotal: 100 }), 50, NOW).error).toMatch('فأكثر');
    expect(couponDiscount(coupon({ maxUses: 3, uses: 2 }), 50, NOW).error).toBeUndefined();
  });
  it('الإجمالي يطرح الخصم ويبقى null بدون سعر توصيل', () => {
    expect(orderTotal(100, 15, 10)).toBe(105);
    expect(orderTotal(100, null, 10)).toBeNull();
    expect(orderTotal(100, 15)).toBe(115);
  });
});

describe('إحصائيات المبيعات', () => {
  const products: Product[] = [{
    id: 'p1', name: 'دفتر', description: '', categoryId: 'c', price: 50, images: [], featured: false, preorder: false, active: true, createdAt: 0,
    variants: [{ id: 'v1', name: 'أحمر', stock: 1 }, { id: 'v2', name: 'أزرق', stock: 9 }],
  }, {
    id: 'p2', name: 'حجز', description: '', categoryId: 'c', price: 5, images: [], featured: false, preorder: true, active: true, createdAt: 0,
    variants: [{ id: 'v1', name: 'عادي', stock: 0 }],
  }];
  const orders = [
    order({ id: 'a', discount: 10, deliveryFee: 15 }),
    order({ id: 'b', createdAt: NOW - 3 * 86400000, payment: 'bank', paymentStatus: 'pending_review', deliveryFee: null, delivery: { name: 'x', phone: '', city: 'بنغازي', address: '' } }),
    order({ id: 'c', status: 'cancelled' }),
    order({ id: 'd', createdAt: NOW - 40 * 86400000 }),
  ];
  const s = salesStats(orders, products, NOW);
  it('اليوم والأسبوع والشهر بعد الخصم وبدون الملغاة', () => {
    expect(s.today).toEqual({ orders: 1, sales: 90 });
    expect(s.week).toEqual({ orders: 2, sales: 190 });
    expect(s.month.orders).toBe(2);
    expect(s.cancelled).toBe(1);
    expect(s.avgOrder).toBeCloseTo(290 / 3);
  });
  it('الترتيب والمدن وطرق الدفع والمخزون المنخفض', () => {
    expect(s.topProducts[0]).toMatchObject({ id: 'p1', qty: 6 });
    expect(s.byCity[0]).toEqual({ city: 'طرابلس', orders: 2 });
    expect(s.byPayment).toContainEqual({ method: 'bank', orders: 1 });
    expect(s.lowStock).toEqual([{ productId: 'p1', name: 'دفتر', variant: 'أحمر', stock: 1 }]);
    expect(s.pendingReview).toBe(1);
    expect(s.pendingFee).toBe(1);
  });
});

describe('مراحل الطلب', () => {
  it('التحويل المصرفي لا يُعتبر مدفوعاً قبل تأكيد الإدارة', () => {
    expect(orderStage(order({ payment: 'bank', paymentStatus: 'unpaid' }))).toBe('awaiting_proof');
    expect(orderStage(order({ payment: 'bank', paymentStatus: 'pending_review' }))).toBe('review');
    expect(orderStage(order({ payment: 'bank', paymentStatus: 'rejected' }))).toBe('awaiting_proof');
    expect(orderStage(order({ payment: 'bank', paymentStatus: 'paid', status: 'confirmed' }))).toBe('confirmed');
    expect(paymentLabel(order({ payment: 'bank', paymentStatus: 'unpaid' }))).toBe('بانتظار إثبات التحويل');
    expect(customerStatus(order({ payment: 'bank', paymentStatus: 'pending_review' }))).toBe('قيد مراجعة التحويل');
  });
  it('الدفع عند الاستلام ومراحل التجهيز', () => {
    expect(orderStage(order())).toBe('new');
    expect(orderStage(order({ status: 'confirmed' }))).toBe('confirmed');
    expect(orderStage(order({ status: 'ready' }))).toBe('ready');
    expect(orderStage(order({ status: 'shipping', payment: 'bank' }))).toBe('shipping');
    expect(orderStage(order({ status: 'cancelled', payment: 'bank', paymentStatus: 'pending_review' }))).toBe('cancelled');
    expect(customerStatus(order())).toBe('بانتظار التأكيد');
  });
  it('الفاتورة والتقييم بعد الاستلام فقط', () => {
    expect(invoiceAvailable(order(), false)).toBe(false);
    expect(invoiceAvailable(order({ status: 'shipping' }), false)).toBe(false);
    expect(invoiceAvailable(order({ status: 'delivered' }), false)).toBe(true);
    expect(invoiceAvailable(order(), true)).toBe(true);
    expect(canReview(order({ status: 'shipping' }))).toBe(false);
    expect(canReview(order({ status: 'delivered' }))).toBe(true);
  });
  it('كود الطلب 6 أحرف بلا أحرف ملتبسة', () => {
    for (let i = 0; i < 50; i++) expect(makeOrderCode()).toMatch(/^[A-HJKMNP-Z2-9]{6}$/);
    expect(makeOrderCode(() => 0)).toBe('AAAAAA');
  });
  it('حدث السجل الزمني', () => {
    const e = makeEvent('status', 'x'.repeat(400), { uid: 'a', name: 'مدير' }, 5);
    expect(e).toMatchObject({ at: 5, type: 'status', by: 'a', byName: 'مدير' });
    expect(e.text).toHaveLength(300);
  });
});

describe('بحث وفلترة طلبات الإدارة', () => {
  const list = [
    order({ id: 'a', number: 'TL-1', code: 'ABC234', createdAt: 1000, delivery: { name: 'سارة علي', phone: '0911111111', city: 'طرابلس', address: 'x' } }),
    order({ id: 'b', number: 'TL-2', createdAt: 2000, payment: 'bank', paymentStatus: 'pending_review', delivery: { name: 'أحمد', phone: '0922222222', city: 'بنغازي', address: 'x' } }),
    order({ id: 'c', number: 'TL-3', createdAt: 3000, status: 'delivered', phone2: '0933333333' }),
    order({ id: 'd', number: 'TL-4', createdAt: 4000, status: 'cancelled' }),
  ];
  const ids = (f: Parameters<typeof filterOrders>[1]) => filterOrders(list, f).map((o) => o.id);
  it('بحث بالرقم والكود والاسم والهاتف', () => {
    expect(ids({ q: 'TL-2' })).toEqual(['b']);
    expect(ids({ q: 'abc234' })).toEqual(['a']); // دون حساسية لحالة الأحرف
    expect(ids({ q: 'ABC234' })).toEqual(['a']);
    expect(ids({ q: 'ساره' })).toEqual(['a']);
    expect(ids({ q: '092 222' })).toEqual(['b']);
    expect(ids({ q: '0933' })).toEqual(['c']);
  });
  it('فلترة بالمرحلة والدفع والمدينة والتاريخ والترتيب', () => {
    expect(ids({ stage: 'open' })).toEqual(['b', 'a']);
    expect(ids({ stage: 'review' })).toEqual(['b']);
    expect(ids({ payment: 'bank' })).toEqual(['b']);
    expect(ids({ city: 'بنغازي' })).toEqual(['b']);
    expect(ids({ from: 1500, to: 3500 })).toEqual(['c', 'b']);
    expect(ids({ sort: 'old' })).toEqual(['a', 'b', 'c', 'd']);
    const c = stageCounts(list);
    expect([c.new, c.review, c.delivered, c.cancelled]).toEqual([1, 1, 1, 1]);
  });
});

describe('الصلاحيات حسب الشخص', () => {
  it('المالك كل شيء، والافتراضي للمدير والموظف', () => {
    expect(permsOf({ role: 'owner', perms: [] })).toHaveLength(8);
    expect(permsOf({ role: 'admin' })).toHaveLength(8);
    expect(permsOf({ role: 'staff' })).toEqual(['orders', 'stock']);
    expect(permsOf({ role: 'customer', perms: ['orders'] })).toEqual([]);
    expect(permsOf(null)).toEqual([]);
  });
  it('الصلاحيات المخصصة تُحترم', () => {
    const u = { role: 'staff' as const, perms: ['payments' as const] };
    expect(can(u, 'payments')).toBe(true);
    expect(can(u, 'orders')).toBe(false);
    expect(can({ role: 'admin', perms: ['products'] }, 'settings')).toBe(false);
  });
});

describe('الاقتراحات والتقييمات والعناوين', () => {
  const P = (id: string, cat: string, x: Partial<Product> = {}): Product => ({
    id, name: id, description: '', categoryId: cat, price: 10, images: [], featured: false, preorder: false, active: true,
    variants: [{ id: 'v', name: 'v', stock: 5 }], createdAt: 0, ...x,
  });
  const all = [P('a', 'pens'), P('b', 'pens'), P('c', 'bags', { suggested: true }), P('d', 'bags', { variants: [{ id: 'v', name: 'v', stock: 0 }] }), P('e', 'tech', { active: false })];
  it('المشابهة من نفس التصنيف وبدون النافد أو المخفي', () => {
    expect(similarProducts(all[0], all).map((p) => p.id)).toEqual(['b', 'c']);
  });
  it('التكميلية: ليست في السلة، والمقترحة أولاً', () => {
    const lines = [{ productId: 'a' } as CartLine];
    expect(complementProducts(lines, all).map((p) => p.id)).toEqual(['c', 'b']);
  });
  it('متوسط التقييم', () => {
    expect(ratingSummary([])).toEqual({ avg: 0, count: 0 });
    expect(ratingSummary([{ rating: 5 }, { rating: 4 }, { rating: 4 }])).toEqual({ avg: 4.3, count: 3 });
  });
  it('العنوان والبحث في المدن', () => {
    expect(validateAddress({ label: '', name: 'سارة', phone: '0912345678', cityId: 'x', city: 'طرابلس', address: 'حي الأندلس', notes: '' })).toEqual({});
    expect(Object.keys(validateAddress({ label: '', name: '', phone: '1', cityId: null, city: '', address: '', notes: '' }))).toHaveLength(4);
    const cities = [{ id: '1', name: 'طرابلس' }, { id: '2', name: 'الزاوية' }, { id: '3', name: 'مصراتة' }] as City[];
    expect(searchCities(cities, 'زاويه').map((c) => c.id)).toEqual(['2']);
    expect(searchCities(cities, '')).toHaveLength(3);
  });
});

describe('التقرير المالي', () => {
  it('يفصل النقد والتحويلات المؤكدة والمعلقة ورسوم التوصيل', () => {
    const r = financeReport([
      order({ status: 'delivered', subtotal: 100, deliveryFee: 10 }),
      order({ status: 'new', subtotal: 50, deliveryFee: null }),
      order({ payment: 'bank', paymentStatus: 'paid', status: 'confirmed', subtotal: 80, discount: 8, deliveryFee: 15 }),
      order({ payment: 'bank', paymentStatus: 'pending_review', subtotal: 40, deliveryFee: 5 }),
      order({ status: 'cancelled', subtotal: 999, deliveryFee: 10 }),
      order({ status: 'delivered', subtotal: 70, createdAt: NOW + 10 * 86400000 }),
    ], null, NOW + 86400000);
    expect(r).toMatchObject({ orders: 5, newOrders: 2, completed: 1, cancelled: 1, sales: 262, delivery: 30, discounts: 8, cashCollected: 110, transfersConfirmed: 87, transfersPending: 45 });
  });
});

describe('صوت طلوبي في مراحل الطلب', () => {
  const stages: Partial<Order>[] = [
    { status: 'new' }, { payment: 'bank', paymentStatus: 'unpaid' }, { payment: 'bank', paymentStatus: 'pending_review' },
    { status: 'confirmed' }, { status: 'preparing' }, { status: 'ready' }, { status: 'shipping' }, { status: 'delivered' }, { status: 'cancelled' },
  ];
  it('لكل مرحلة عنوان ونص ومزاج', () => {
    for (const x of stages) { const v = stageVoice(order(x)); expect(v.title).toBeTruthy(); expect(v.text).toBeTruthy(); expect(v.mood).toBeTruthy(); }
  });
  it('الشخصية تتغيّر حسب الموقف ولا تتكرر في كل المراحل', () => {
    expect(new Set(stages.map((x) => stageVoice(order(x)).mood)).size).toBeGreaterThanOrEqual(7);
    expect(stageVoice(order({ status: 'shipping' })).mood).toBe('ship');
    expect(stageVoice(order({ status: 'preparing' })).mood).toBe('prepare');
    expect(stageVoice(order({ payment: 'bank', paymentStatus: 'pending_review' })).mood).toBe('review');
  });
  it('رفض الإيصال يظهر السبب بمزاج «يصلّح»', () => {
    const v = stageVoice(order({ payment: 'bank', paymentStatus: 'rejected', paymentNote: 'الصورة غير واضحة' }));
    expect(v.mood).toBe('fix'); expect(v.text).toContain('الصورة غير واضحة');
  });
  it('الإلغاء يظهر السبب، والشحن بالدفع عند الاستلام يذكّر بالمبلغ', () => {
    expect(stageVoice(order({ status: 'cancelled', cancelReason: 'طلب العميل' })).text).toContain('طلب العميل');
    expect(stageVoice(order({ status: 'shipping' })).text).toContain('المبلغ');
    expect(stageVoice(order({ status: 'shipping', payment: 'bank', paymentStatus: 'paid' })).text).not.toContain('المبلغ');
  });
  it('مدينة بلا سعر توصيل: نذكر تحديد السعر', () => {
    expect(stageVoice(order({ deliveryFee: null })).text).toContain('رسوم التوصيل');
  });
});
