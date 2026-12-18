import { describe, expect, it } from 'vitest';
import {
  addLine, canAssignRole, cartCount, cartSubtotal, formatPrice, hasRole, isValidPhone, makeOrderNumber,
  normalizeArabic, queryProducts, setLineQty, statusStep, validateDelivery,
} from './logic';
import { PREVIEW_PRODUCTS } from './seed';
import type { CartLine, Product } from './types';

const line = (o: Partial<CartLine> = {}): CartLine => ({
  productId: 'p', variantId: 'v', name: 'منتج', variantName: 'أسود', price: 95, image: '', qty: 1, preorder: false, ...o,
});

describe('السلة', () => {
  it('تضيف وتدمج الأسطر المتطابقة', () => {
    let c = addLine([], line(), 10);
    c = addLine(c, line({ qty: 2 }), 10);
    expect(c).toHaveLength(1);
    expect(c[0].qty).toBe(3);
  });
  it('لا تتجاوز المخزون', () => {
    const c = addLine([line({ qty: 4 })], line({ qty: 5 }), 6);
    expect(c[0].qty).toBe(6);
    expect(addLine([], line(), 0)).toEqual([]);
  });
  it('الحجز المسبق لا يتقيّد بالمخزون', () => {
    expect(addLine([], line({ qty: 5, preorder: true }), 0)[0].qty).toBe(5);
  });
  it('تحذف السطر عند الكمية صفر وتحسب المجاميع', () => {
    const c = [line({ qty: 2 }), line({ variantId: 'x', price: 10.5 })];
    expect(cartCount(c)).toBe(3);
    expect(cartSubtotal(c)).toBe(200.5);
    expect(setLineQty(c, 'p', 'v', 0)).toHaveLength(1);
  });
});

describe('البحث والفلترة والترتيب', () => {
  const ps: Product[] = [
    ...PREVIEW_PRODUCTS,
    { ...PREVIEW_PRODUCTS[0], id: 'b', name: 'دفتر ملاحظات', description: '', categoryId: 'desk', price: 20, createdAt: 2e12, featured: false },
    { ...PREVIEW_PRODUCTS[0], id: 'c', name: 'سماعة', description: '', categoryId: 'tech', price: 150, createdAt: 1, preorder: true, variants: [{ id: 'd', name: 'أبيض', stock: 0 }] },
    { ...PREVIEW_PRODUCTS[0], id: 'h', name: 'مخفي', active: false },
  ];
  it('يستبعد المنتجات المخفية', () => expect(queryProducts(ps, {}).map((p) => p.id)).not.toContain('h'));
  it('يبحث بالعربية متجاهلاً الهمزات والتاء المربوطة', () => {
    expect(queryProducts(ps, { text: 'حقيبه ايباد' }).map((p) => p.id)).toEqual(['ipad-organizer']);
    expect(normalizeArabic('إيبادٌ')).toBe('ايباد');
  });
  it('يفلتر بالتصنيف والحجز المسبق', () => {
    expect(queryProducts(ps, { categoryId: 'desk' }).map((p) => p.id)).toEqual(['b']);
    expect(queryProducts(ps, { categoryId: 'preorder' }).map((p) => p.id)).toEqual(['c']);
  });
  it('يرتّب حسب السعر والأحدث', () => {
    expect(queryProducts(ps, { sort: 'priceAsc' }).map((p) => p.price)).toEqual([20, 95, 150]);
    expect(queryProducts(ps, { sort: 'new' })[0].id).toBe('b');
  });
});

describe('إتمام الطلب', () => {
  it('يتحقق من رقم الهاتف الليبي', () => {
    expect(isValidPhone('0912345678')).toBe(true);
    expect(isValidPhone('+218 92 345 6789')).toBe(true);
    expect(isValidPhone('12345')).toBe(false);
  });
  it('يتحقق من بيانات التوصيل', () => {
    expect(validateDelivery({ name: 'سارة علي', phone: '0912345678', city: 'طرابلس', address: 'حي الأندلس، شارع 5' })).toEqual({});
    expect(Object.keys(validateDelivery({ name: '', phone: '1', city: '', address: '' }))).toHaveLength(4);
  });
  it('يولّد رقم طلب مقروءاً', () => {
    expect(makeOrderNumber(new Date(2026, 11, 18).getTime(), 0)).toBe('TL-261218-1000');
    expect(statusStep('shipping')).toBe(4);
    expect(statusStep('ready')).toBe(3);
    expect(formatPrice(95)).toBe('95 د.ل');
  });
});

describe('الصلاحيات', () => {
  it('ترتيب الأدوار', () => {
    expect(hasRole('owner', 'admin')).toBe(true);
    expect(hasRole('staff', 'admin')).toBe(false);
    expect(hasRole(undefined, 'staff')).toBe(false);
  });
  it('من يعيّن الأدوار', () => {
    expect(canAssignRole('owner', 'customer', 'admin')).toBe(true);
    expect(canAssignRole('owner', 'customer', 'owner')).toBe(false);
    expect(canAssignRole('admin', 'customer', 'staff')).toBe(false); // الصلاحيات للمالك فقط
    expect(canAssignRole('admin', 'staff', 'admin')).toBe(false);
    expect(canAssignRole('admin', 'admin', 'customer')).toBe(false);
    expect(canAssignRole('staff', 'customer', 'staff')).toBe(false);
  });
});
