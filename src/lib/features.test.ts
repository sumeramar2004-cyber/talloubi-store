import { describe, expect, it } from 'vitest';
import { couponDiscount, customerCanCancel, normalizeCode, orderTotal, salesStats } from './logic';
import type { Coupon, Order, Product } from './types';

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
    expect(couponDiscount(coupon({ minSubtotal: 100 }), 50, NOW).error).toMatch('على الأقل');
    expect(couponDiscount(coupon({ maxUses: 3, uses: 2 }), 50, NOW).error).toBeUndefined();
  });
  it('الإجمالي يطرح الخصم ويبقى null بدون سعر توصيل', () => {
    expect(orderTotal(100, 15, 10)).toBe(105);
    expect(orderTotal(100, null, 10)).toBeNull();
    expect(orderTotal(100, 15)).toBe(115);
  });
});

describe('إلغاء العميل', () => {
  it('مسموح فقط للطلب الجديد غير المدفوع أو المرفوض إثباته', () => {
    expect(customerCanCancel(order())).toBe(true);
    expect(customerCanCancel(order({ paymentStatus: 'rejected' }))).toBe(true);
    expect(customerCanCancel(order({ paymentStatus: 'pending_review' }))).toBe(false);
    expect(customerCanCancel(order({ paymentStatus: 'paid' }))).toBe(false);
    expect(customerCanCancel(order({ status: 'confirmed' }))).toBe(false);
    expect(customerCanCancel(order({ status: 'cancelled' }))).toBe(false);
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
