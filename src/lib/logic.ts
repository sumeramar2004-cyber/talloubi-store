import type {
  BankDetails, CartLine, City, DeliveryInfo, HomeAd, Order, OrderStatus, PaymentMethod, PaymentStatus, Product, Role, StoreSettings,
} from './types';

/** «95 د.ل» */
export function formatPrice(n: number): string {
  const v = Number.isInteger(n) ? String(n) : n.toFixed(2);
  return `${v} د.ل`;
}

export function cartCount(lines: CartLine[]): number {
  return lines.reduce((s, l) => s + l.qty, 0);
}

export function cartSubtotal(lines: CartLine[]): number {
  return Math.round(lines.reduce((s, l) => s + l.price * l.qty, 0) * 100) / 100;
}

/** يضيف سطراً للسلة أو يزيد كميته، دون تجاوز المخزون المتاح. */
export function addLine(lines: CartLine[], line: CartLine, maxStock: number): CartLine[] {
  const i = lines.findIndex((l) => l.productId === line.productId && l.variantId === line.variantId);
  const limit = line.preorder ? 99 : Math.max(0, maxStock);
  if (i === -1) {
    const qty = Math.min(line.qty, limit);
    return qty > 0 ? [...lines, { ...line, qty }] : lines;
  }
  const next = [...lines];
  next[i] = { ...next[i], qty: Math.min(next[i].qty + line.qty, limit) };
  return next;
}

export function setLineQty(lines: CartLine[], productId: string, variantId: string, qty: number): CartLine[] {
  if (qty <= 0) return lines.filter((l) => !(l.productId === productId && l.variantId === variantId));
  return lines.map((l) => (l.productId === productId && l.variantId === variantId ? { ...l, qty } : l));
}

export function totalStock(p: Product): number {
  return p.variants.reduce((s, v) => s + Math.max(0, v.stock), 0);
}

export function isAvailable(p: Product): boolean {
  return p.preorder || totalStock(p) > 0;
}

export type SortKey = 'new' | 'priceAsc' | 'priceDesc' | 'name';

export interface ProductQuery {
  text?: string;
  categoryId?: string; // 'all' أو معرف التصنيف أو 'preorder'
  sort?: SortKey;
  inStockOnly?: boolean;
}

/** يزيل التشكيل ويوحّد الهمزات والتاء المربوطة والياء لتسهيل البحث بالعربية. */
export function normalizeArabic(s: string): string {
  return s
    .toLowerCase()
    .replace(/[\u064B-\u0652\u0640]/g, '')
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .trim();
}

export function queryProducts(products: Product[], q: ProductQuery): Product[] {
  const text = normalizeArabic(q.text ?? '');
  let list = products.filter((p) => p.active);
  if (q.categoryId === 'preorder') list = list.filter((p) => p.preorder);
  else if (q.categoryId && q.categoryId !== 'all') list = list.filter((p) => p.categoryId === q.categoryId);
  if (q.inStockOnly) list = list.filter(isAvailable);
  if (text) {
    const words = text.split(/\s+/).filter(Boolean);
    list = list.filter((p) => {
      const hay = normalizeArabic(`${p.name} ${p.description} ${p.variants.map((v) => v.name).join(' ')}`);
      return words.every((w) => hay.includes(w));
    });
  }
  const sorted = [...list];
  switch (q.sort ?? 'new') {
    case 'priceAsc': sorted.sort((a, b) => a.price - b.price); break;
    case 'priceDesc': sorted.sort((a, b) => b.price - a.price); break;
    case 'name': sorted.sort((a, b) => a.name.localeCompare(b.name, 'ar')); break;
    default: sorted.sort((a, b) => b.createdAt - a.createdAt);
  }
  return sorted;
}

/** رقم ليبي: 09XXXXXXXX أو +2189XXXXXXXX */
export function isValidPhone(phone: string): boolean {
  const p = phone.replace(/[\s-]/g, '');
  return /^(?:\+?218|0)9[1-6]\d{7}$/.test(p);
}

export function validateDelivery(d: DeliveryInfo): Partial<Record<keyof DeliveryInfo, string>> {
  const e: Partial<Record<keyof DeliveryInfo, string>> = {};
  if (d.name.trim().length < 3) e.name = 'اكتب الاسم الكامل';
  if (!isValidPhone(d.phone)) e.phone = 'رقم هاتف غير صحيح (مثال: 0912345678)';
  if (!d.city.trim()) e.city = 'اختر المدينة';
  if (d.address.trim().length < 5) e.address = 'اكتب العنوان بالتفصيل';
  return e;
}

export const STATUS_STEPS: OrderStatus[] = ['new', 'confirmed', 'preparing', 'shipping', 'delivered'];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  new: 'استلمنا طلبك',
  confirmed: 'تم التأكيد',
  preparing: 'قيد التجهيز',
  shipping: 'في الطريق',
  delivered: 'وصل',
  cancelled: 'ملغي',
};

export function statusStep(s: OrderStatus): number {
  return STATUS_STEPS.indexOf(s);
}

export function makeOrderNumber(now = Date.now(), rand = Math.random()): string {
  const d = new Date(now);
  const ymd = `${String(d.getFullYear()).slice(2)}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`;
  return `TL-${ymd}-${Math.floor(rand * 9000 + 1000)}`;
}

const RANK: Record<Role, number> = { customer: 0, staff: 1, admin: 2, owner: 3 };

/** هل يملك الدور صلاحية مستوى معين على الأقل؟ */
export function hasRole(role: Role | undefined, min: Role): boolean {
  return RANK[role ?? 'customer'] >= RANK[min];
}

/** من يستطيع تغيير دور مستخدم إلى دور آخر */
export function canAssignRole(actor: Role, target: Role, newRole: Role): boolean {
  if (actor === 'owner') return target !== 'owner' && newRole !== 'owner';
  if (actor === 'admin') return RANK[target] < RANK.admin && RANK[newRole] < RANK.admin;
  return false;
}

/* ------------------------------------------------------------------ */
/* الدفع والتوصيل والإعدادات                                            */
/* ------------------------------------------------------------------ */

/** الإعدادات الافتراضية قبل أن يحفظ المدير أي شيء: الدفع عند الاستلام فقط، ولا حسابات تواصل */
export const DEFAULT_SETTINGS: StoreSettings = {
  payments: { cod: true, bank: false },
  contact: { whatsapp: '', instagram: '', facebook: '', tiktok: '' },
  about: '',
  deliveryNote: '',
  pages: { privacy: '', terms: '', returns: '', faq: '' },
};

export const EMPTY_BANK: BankDetails = { bankName: '', accountName: '', accountNumber: '', iban: '', instructions: '' };

/** يدمج إعدادات محفوظة (قد تكون ناقصة) مع القيم الافتراضية */
export function mergeSettings(raw: Partial<StoreSettings> | null | undefined): StoreSettings {
  const r = raw ?? {};
  return {
    payments: { ...DEFAULT_SETTINGS.payments, ...(r.payments ?? {}) },
    contact: { ...DEFAULT_SETTINGS.contact, ...(r.contact ?? {}) },
    about: r.about ?? '',
    deliveryNote: r.deliveryNote ?? '',
    pages: { ...DEFAULT_SETTINGS.pages, ...(r.pages ?? {}) },
  };
}

/** هل بيانات التحويل المصرفي مكتملة بما يكفي لعرضها للعميل؟ */
export function bankReady(b: BankDetails | null | undefined): boolean {
  return !!b && !!b.bankName.trim() && !!b.accountName.trim() && !!(b.accountNumber.trim() || b.iban.trim());
}

/** طرق الدفع التي تظهر للعميل */
export function availablePayments(s: StoreSettings, bank: BankDetails | null): PaymentMethod[] {
  const out: PaymentMethod[] = [];
  if (s.payments.cod) out.push('cod');
  if (s.payments.bank && bankReady(bank)) out.push('bank');
  return out;
}

export const PAYMENT_LABEL: Record<PaymentMethod, string> = { cod: 'الدفع عند الاستلام', bank: 'تحويل مصرفي' };

export const PAYMENT_STATUS_LABEL: Record<PaymentStatus, string> = {
  unpaid: 'لم يُدفع بعد',
  pending_review: 'الحوالة قيد المراجعة',
  paid: 'تم تأكيد الدفع',
  rejected: 'رُفض إثبات الحوالة',
};

/** حالة الدفع للطلب (الطلبات القديمة بلا حقل تُعامل كغير مدفوعة) */
export function paymentStatusOf(o: Pick<Order, 'paymentStatus'>): PaymentStatus {
  return o.paymentStatus ?? 'unpaid';
}

/** الإجمالي = المجموع + التوصيل؛ null إذا لم يُحدَّد سعر التوصيل بعد. (بدون تقريب لتطابق تحقق قواعد الأمان) */
export function orderTotal(subtotal: number, fee: number | null): number | null {
  return fee === null ? null : subtotal + fee;
}

/** المدن المفعّلة مرتبة */
export function activeCities(cities: City[]): City[] {
  return cities.filter((c) => c.active).sort((a, b) => a.order - b.order || a.name.localeCompare(b.name, 'ar'));
}

export function isValidFee(n: unknown): n is number {
  return typeof n === 'number' && Number.isFinite(n) && n >= 0 && n <= 10000;
}

/** الإعلانات الظاهرة الآن: مفعّلة وضمن فترة العرض، مرتبة */
export function visibleAds(ads: HomeAd[], now = Date.now()): HomeAd[] {
  return ads
    .filter((a) => a.active && (a.startAt == null || a.startAt <= now) && (a.endAt == null || a.endAt >= now))
    .sort((a, b) => a.order - b.order || b.createdAt - a.createdAt);
}

/** رابط آمن: داخلي يبدأ بـ / أو خارجي https:// — يمنع javascript: وغيرها */
export function isSafeLink(link: string): boolean {
  return link === '' || /^\/[^/\\]/.test(link) || link === '/' || /^https:\/\/[^\s]+$/i.test(link);
}

export function isHttpsUrl(s: string): boolean {
  return /^https:\/\/[^\s]+$/i.test(s.trim());
}

/** رقم واتساب بصيغة دولية بدون + (مثال 2189XXXXXXXX) */
export function normalizeWhatsapp(s: string): string {
  let d = s.replace(/[^\d]/g, '');
  if (d.startsWith('00')) d = d.slice(2);
  if (d.startsWith('09')) d = `218${d.slice(1)}`;
  return d;
}

export function whatsappLink(number: string, text?: string): string {
  const n = normalizeWhatsapp(number);
  return `https://wa.me/${n}${text ? `?text=${encodeURIComponent(text)}` : ''}`;
}

export interface SignupForm { name: string; email: string; password: string; phone: string; cityId: string; cityOther: string }

/** التحقق من حقول إنشاء الحساب — كل الحقول إجبارية. cityId = 'other' تعني «مدينة أخرى» */
export function validateSignup(f: SignupForm): Partial<Record<keyof SignupForm, string>> {
  const e: Partial<Record<keyof SignupForm, string>> = {};
  if (f.name.trim().length < 3) e.name = 'اكتب اسمك الكامل (3 أحرف على الأقل)';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) e.email = 'اكتب بريداً إلكترونياً صحيحاً';
  if (f.password.length < 6) e.password = 'كلمة المرور يجب أن تكون 6 أحرف على الأقل';
  if (!f.phone.trim()) e.phone = 'رقم الهاتف مطلوب';
  else if (!isValidPhone(f.phone)) e.phone = 'رقم هاتف غير صحيح (مثال: 0912345678)';
  if (!f.cityId) e.cityId = 'اختر مدينتك';
  else if (f.cityId === 'other' && f.cityOther.trim().length < 2) e.cityOther = 'اكتب اسم مدينتك';
  return e;
}

/** تنبيهات للإدارة: أسعار في الطلب تختلف عن أسعار المنتجات الحالية أو مجموع غير مطابق */
export function orderPriceIssues(o: Pick<Order, 'lines' | 'subtotal'>, products: Product[]): string[] {
  const issues: string[] = [];
  for (const l of o.lines) {
    const p = products.find((x) => x.id === l.productId);
    if (!p) issues.push(`«${l.name}» غير موجود في الكتالوج الحالي`);
    else if (p.price !== l.price) issues.push(`سعر «${l.name}» في الطلب ${formatPrice(l.price)} والسعر الحالي ${formatPrice(p.price)}`);
  }
  if (Math.abs(cartSubtotal(o.lines) - o.subtotal) > 0.001) issues.push(`المجموع المسجّل ${formatPrice(o.subtotal)} لا يطابق مجموع الأصناف ${formatPrice(cartSubtotal(o.lines))}`);
  return issues;
}
