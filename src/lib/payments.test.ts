import { describe, expect, it } from 'vitest';
import {
  activeCities, availablePayments, bankReady, DEFAULT_SETTINGS, EMPTY_BANK, isSafeLink, mergeSettings, normalizeWhatsapp,
  orderPriceIssues, orderTotal, paymentStatusOf, validateSignup, visibleAds,
} from './logic';
import type { HomeAd, Product } from './types';

const BANK = { ...EMPTY_BANK, bankName: 'مصرف', accountName: 'صاحب الحساب', accountNumber: '123' };

describe('طرق الدفع', () => {
  it('الافتراضي: الدفع عند الاستلام فقط، بدون بيانات بنك مخترعة', () => {
    expect(availablePayments(DEFAULT_SETTINGS, null)).toEqual(['cod']);
    expect(bankReady(EMPTY_BANK)).toBe(false);
  });
  it('التحويل لا يظهر قبل إدخال بيانات الحساب', () => {
    const s = mergeSettings({ payments: { cod: true, bank: true } });
    expect(availablePayments(s, null)).toEqual(['cod']);
    expect(availablePayments(s, { ...BANK, accountNumber: '' })).toEqual(['cod']);
    expect(availablePayments(s, BANK)).toEqual(['cod', 'bank']);
    expect(availablePayments(s, { ...BANK, accountNumber: '', iban: 'LY12' })).toEqual(['cod', 'bank']);
  });
  it('يمكن تعطيل كل طريقة على حدة', () => {
    expect(availablePayments(mergeSettings({ payments: { cod: false, bank: true } }), BANK)).toEqual(['bank']);
    expect(availablePayments(mergeSettings({ payments: { cod: false, bank: false } }), BANK)).toEqual([]);
  });
  it('الطلبات القديمة بلا حالة دفع تعتبر غير مدفوعة', () => {
    expect(paymentStatusOf({})).toBe('unpaid');
    expect(paymentStatusOf({ paymentStatus: 'pending_review' })).toBe('pending_review');
  });
});

describe('التوصيل', () => {
  it('الإجمالي = المجموع + التوصيل، وفارغ لـ«مدينة أخرى»', () => {
    expect(orderTotal(190, 15)).toBe(205);
    expect(orderTotal(190, 0)).toBe(190);
    expect(orderTotal(190, null)).toBeNull();
  });
  it('المدن المفعّلة فقط وبالترتيب', () => {
    const list = activeCities([
      { id: 'b', name: 'بنغازي', fee: 30, active: true, order: 2 },
      { id: 's', name: 'سبها', fee: 40, active: false, order: 0 },
      { id: 't', name: 'طرابلس', fee: 15, active: true, order: 1 },
    ]);
    expect(list.map((c) => c.id)).toEqual(['t', 'b']);
  });
});

describe('إنشاء الحساب', () => {
  const ok = { name: 'سارة علي', email: 'sara@test.ly', password: 'secret1', phone: '0912345678', cityId: 'tripoli', cityOther: '' };
  it('يقبل بيانات كاملة', () => expect(validateSignup(ok)).toEqual({}));
  it('كل الحقول إجبارية برسائل عربية', () => {
    const e = validateSignup({ name: '', email: 'x', password: '1', phone: '', cityId: '', cityOther: '' });
    expect(Object.keys(e).sort()).toEqual(['cityId', 'email', 'name', 'password', 'phone']);
    expect(e.phone).toBe('رقم الهاتف مطلوب');
  });
  it('رقم هاتف غير ليبي مرفوض', () => expect(validateSignup({ ...ok, phone: '0812345678' }).phone).toMatch(/غير صحيح/));
  it('«مدينة أخرى» تتطلب كتابة الاسم', () => {
    expect(validateSignup({ ...ok, cityId: 'other' }).cityOther).toBeTruthy();
    expect(validateSignup({ ...ok, cityId: 'other', cityOther: 'غات' })).toEqual({});
  });
});

describe('الإعلانات', () => {
  const ad = (id: string, extra: Partial<HomeAd> = {}): HomeAd => ({
    id, title: id, description: '', image: '', buttonText: '', link: '', productId: '', active: true, order: 1, startAt: null, endAt: null, createdAt: 0, ...extra,
  });
  it('يعرض المفعّل ضمن الفترة فقط، مرتباً', () => {
    const now = 1_000_000;
    const out = visibleAds([
      ad('c', { order: 3 }), ad('a', { order: 1 }), ad('hidden', { active: false }),
      ad('future', { startAt: now + 1 }), ad('past', { endAt: now - 1 }), ad('b', { order: 2, startAt: now - 5, endAt: now + 5 }),
    ], now);
    expect(out.map((a) => a.id)).toEqual(['a', 'b', 'c']);
  });
  it('روابط آمنة فقط', () => {
    expect(isSafeLink('/preorders')).toBe(true);
    expect(isSafeLink('https://example.com')).toBe(true);
    expect(isSafeLink('')).toBe(true);
    expect(isSafeLink('javascript:alert(1)')).toBe(false);
    expect(isSafeLink('//evil.com')).toBe(false);
    expect(isSafeLink('http://example.com')).toBe(false);
  });
});

describe('أدوات أخرى', () => {
  it('توحيد رقم واتساب', () => {
    expect(normalizeWhatsapp('091-234-5678')).toBe('218912345678');
    expect(normalizeWhatsapp('+218 91 234 5678')).toBe('218912345678');
    expect(normalizeWhatsapp('00218912345678')).toBe('218912345678');
  });
  it('تنبيه الإدارة عند اختلاف الأسعار', () => {
    const p = { id: 'p1', price: 95 } as Product;
    const line = { productId: 'p1', variantId: 'v', name: 'حقيبة', variantName: 'أسود', price: 95, image: '', qty: 2, preorder: false };
    expect(orderPriceIssues({ lines: [line], subtotal: 190 }, [p])).toEqual([]);
    expect(orderPriceIssues({ lines: [{ ...line, price: 1 }], subtotal: 2 }, [p])).toHaveLength(1);
    expect(orderPriceIssues({ lines: [line], subtotal: 10 }, [p])).toHaveLength(1);
  });
});
