import type {
  Address, BankDetails, CartLine, City, Coupon, DeliveryInfo, HomeAd, Order, OrderEvent, OrderStatus, PaymentMethod, PaymentStatus, Perm,
  Product, Review, Role, StoreSettings, UserProfile,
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
  if (d.name.trim().length < 3) e.name = 'أدخل الاسم الكامل للمستلم';
  if (!isValidPhone(d.phone)) e.phone = 'رقم الهاتف غير صحيح، أدخله بالصيغة 0912345678';
  if (!d.city.trim()) e.city = 'يُرجى اختيار المدينة';
  if (d.address.trim().length < 5) e.address = 'أدخل العنوان بتفاصيل كافية لتسهيل التوصيل';
  return e;
}

export const STATUS_STEPS: OrderStatus[] = ['new', 'confirmed', 'preparing', 'ready', 'shipping', 'delivered'];

export const STATUS_LABEL: Record<OrderStatus, string> = {
  new: 'بانتظار التأكيد',
  confirmed: 'تم التأكيد',
  preparing: 'قيد التجهيز',
  ready: 'جاهز للشحن',
  shipping: 'في الطريق',
  delivered: 'تم الاستلام',
  cancelled: 'ملغي',
};

/** تسميات قصيرة لشريط التقدّم */
export const STATUS_SHORT: Record<OrderStatus, string> = {
  new: 'استلام', confirmed: 'تأكيد', preparing: 'تجهيز', ready: 'جاهز', shipping: 'الطريق', delivered: 'تم', cancelled: 'ملغي',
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

/** من يستطيع تغيير دور مستخدم: المالك وحده يعيّن المسؤولين والموظفين وصلاحياتهم */
export function canAssignRole(actor: Role, target: Role, newRole: Role): boolean {
  return actor === 'owner' && target !== 'owner' && newRole !== 'owner';
}

/** فريق المتجر (يدخل لوحة الإدارة) */
export function isTeamRole(role: Role | undefined): boolean {
  return role === 'owner' || role === 'admin' || role === 'staff';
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
  faqs: [],
  home: { title: '', subtitle: '' },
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
    faqs: Array.isArray(r.faqs) ? r.faqs.filter((f) => f && typeof f.q === 'string' && typeof f.a === 'string').slice(0, 50) : [],
    home: { ...DEFAULT_SETTINGS.home, ...(r.home ?? {}) },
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

/** الإجمالي = المجموع − الخصم + التوصيل؛ null إذا لم يُحدَّد سعر التوصيل بعد. (نفس ترتيب العمليات في قواعد الأمان) */
export function orderTotal(subtotal: number, fee: number | null, discount = 0): number | null {
  return fee === null ? null : subtotal - discount + fee;
}

/** إشعار خاص من الإدارة لعميل */
export interface CustomerMessage { title: string; body: string; link: string; code: string }
export function validateCustomerMessage(m: CustomerMessage): Partial<Record<keyof CustomerMessage, string>> {
  const e: Partial<Record<keyof CustomerMessage, string>> = {};
  if (m.title.trim().length < 3) e.title = 'أدخل عنواناً للإشعار (3 أحرف على الأقل)';
  else if (m.title.trim().length > 120) e.title = 'يجب ألا يزيد العنوان عن 120 حرفاً';
  if (m.body.trim().length > 500) e.body = 'يجب ألا يزيد نص الإشعار عن 500 حرف';
  if (m.code.trim() && !/^[A-Za-z0-9_-]{1,24}$/.test(m.code.trim())) e.code = 'كود الخصم بأحرف إنجليزية وأرقام فقط';
  if (m.link && !/^\/[\w/?=&.-]*$/.test(m.link)) e.link = 'الرابط يجب أن يكون صفحة داخل المتجر';
  return e;
}

/** يوحّد كود الخصم: أحرف إنجليزية كبيرة وأرقام و - _ فقط */
export function normalizeCode(s: string): string {
  return s.trim().toUpperCase().replace(/[^A-Z0-9_-]/g, '').slice(0, 24);
}

/** قيمة الخصم لكود على مجموع معيّن، أو رسالة خطأ بالعربي. (نفس الحساب في قواعد الأمان) */
export function couponDiscount(c: Coupon | null, subtotal: number, now = Date.now()): { discount: number; error?: string } {
  if (!c || !c.active) return { discount: 0, error: 'رمز الخصم غير صحيح أو غير مفعّل حالياً' };
  if (c.startAt != null && c.startAt > now) return { discount: 0, error: 'رمز الخصم لم يبدأ العمل به بعد' };
  if (c.endAt != null && c.endAt < now) return { discount: 0, error: 'انتهت صلاحية رمز الخصم' };
  if (c.maxUses > 0 && c.uses >= c.maxUses) return { discount: 0, error: 'استُنفد الحد الأقصى لاستخدامات رمز الخصم' };
  if (subtotal < c.minSubtotal) return { discount: 0, error: `يُطبَّق رمز الخصم على الطلبات بقيمة ${formatPrice(c.minSubtotal)} فأكثر` };
  const discount = c.type === 'percent' ? Math.round(subtotal * c.value) / 100 : Math.min(c.value, subtotal);
  return { discount };
}

/* ------------------------------------------------------------------ */
/* إحصائيات المبيعات                                                    */
/* ------------------------------------------------------------------ */
export interface SalesStats {
  today: { orders: number; sales: number };
  week: { orders: number; sales: number };
  month: { orders: number; sales: number };
  avgOrder: number;
  cancelled: number;
  topProducts: { id: string; name: string; qty: number; sales: number }[];
  byCity: { city: string; orders: number }[];
  byPayment: { method: PaymentMethod; orders: number }[];
  lowStock: { productId: string; name: string; variant: string; stock: number }[];
  pendingReview: number;
  pendingFee: number;
}

/** المبيعات = مجموع المنتجات بعد الخصم (بدون التوصيل) للطلبات غير الملغاة */
export function salesStats(orders: Order[], products: Product[], now = Date.now(), lowAt = 2): SalesStats {
  const d = new Date(now);
  const dayStart = new Date(d.getFullYear(), d.getMonth(), d.getDate()).getTime();
  const weekStart = dayStart - 6 * 86400000;
  const monthStart = new Date(d.getFullYear(), d.getMonth(), 1).getTime();
  const live = orders.filter((o) => o.status !== 'cancelled');
  const net = (o: Order) => o.subtotal - (o.discount ?? 0);
  const sum = (from: number) => {
    const l = live.filter((o) => o.createdAt >= from);
    return { orders: l.length, sales: Math.round(l.reduce((s, o) => s + net(o), 0) * 100) / 100 };
  };
  const prod = new Map<string, { id: string; name: string; qty: number; sales: number }>();
  const city = new Map<string, number>();
  const pay = new Map<PaymentMethod, number>();
  for (const o of live) {
    for (const l of o.lines) {
      const x = prod.get(l.productId) ?? { id: l.productId, name: l.name, qty: 0, sales: 0 };
      x.qty += l.qty; x.sales += l.price * l.qty; prod.set(l.productId, x);
    }
    city.set(o.delivery.city || '—', (city.get(o.delivery.city || '—') ?? 0) + 1);
    pay.set(o.payment, (pay.get(o.payment) ?? 0) + 1);
  }
  const lowStock = products.filter((p) => p.active && !p.preorder)
    .flatMap((p) => p.variants.filter((v) => v.stock <= lowAt).map((v) => ({ productId: p.id, name: p.name, variant: v.name, stock: v.stock })))
    .sort((a, b) => a.stock - b.stock);
  return {
    today: sum(dayStart), week: sum(weekStart), month: sum(monthStart),
    avgOrder: live.length ? Math.round((live.reduce((s, o) => s + net(o), 0) / live.length) * 100) / 100 : 0,
    cancelled: orders.length - live.length,
    topProducts: [...prod.values()].sort((a, b) => b.qty - a.qty).slice(0, 5),
    byCity: [...city.entries()].map(([c, n]) => ({ city: c, orders: n })).sort((a, b) => b.orders - a.orders).slice(0, 8),
    byPayment: [...pay.entries()].map(([m, n]) => ({ method: m, orders: n })),
    lowStock,
    pendingReview: orders.filter((o) => o.paymentStatus === 'pending_review').length,
    pendingFee: live.filter((o) => o.deliveryFee === null).length,
  };
}


/** نص حالة الدفع حسب طريقة الدفع: التحويل غير المدفوع = «بانتظار إثبات التحويل» */
export function paymentLabel(o: Pick<Order, 'payment' | 'paymentStatus'>): string {
  const ps = paymentStatusOf(o);
  if (o.payment === 'bank' && ps === 'unpaid') return 'بانتظار إثبات التحويل';
  if (o.payment === 'cod' && ps === 'unpaid') return 'الدفع عند الاستلام';
  return PAYMENT_STATUS_LABEL[ps];
}

/* ------------------------------------------------------------------ */
/* مراحل تجهيز الطلبات (لوحة الإدارة)                                    */
/* ------------------------------------------------------------------ */
export type OrderStage = 'new' | 'awaiting_proof' | 'review' | 'confirmed' | 'preparing' | 'ready' | 'shipping' | 'delivered' | 'cancelled';

export const STAGES: OrderStage[] = ['new', 'awaiting_proof', 'review', 'confirmed', 'preparing', 'ready', 'shipping', 'delivered', 'cancelled'];

export const STAGE_LABEL: Record<OrderStage, string> = {
  new: 'جديدة بانتظار التأكيد',
  awaiting_proof: 'بانتظار إثبات التحويل',
  review: 'مراجعة التحويل',
  confirmed: 'مؤكدة / مدفوعة',
  preparing: 'قيد التجهيز',
  ready: 'جاهزة للشحن',
  shipping: 'في الطريق',
  delivered: 'تم الاستلام',
  cancelled: 'ملغاة',
};

/** المرحلة الحالية للطلب في سير العمل */
export function orderStage(o: Pick<Order, 'status' | 'payment' | 'paymentStatus'>): OrderStage {
  if (o.status === 'cancelled') return 'cancelled';
  if (o.status === 'delivered' || o.status === 'shipping' || o.status === 'ready' || o.status === 'preparing') return o.status;
  const ps = paymentStatusOf(o);
  if (o.payment === 'bank') {
    if (ps === 'pending_review') return 'review';
    if (ps !== 'paid') return 'awaiting_proof';
    return 'confirmed';
  }
  return o.status === 'confirmed' ? 'confirmed' : 'new';
}

/** نص الحالة كما يراه العميل */
export function customerStatus(o: Pick<Order, 'status' | 'payment' | 'paymentStatus'>): string {
  const st = orderStage(o);
  if (st === 'awaiting_proof') return 'بانتظار إثبات التحويل';
  if (st === 'review') return 'قيد مراجعة التحويل';
  if (st === 'confirmed') return 'تم التأكيد';
  return STATUS_LABEL[o.status];
}

/** الفاتورة للعميل بعد الاستلام فقط؛ الإدارة تراها دائماً */
export function invoiceAvailable(o: Pick<Order, 'status'>, isStaff: boolean): boolean {
  return isStaff || o.status === 'delivered';
}

/** التقييم بعد الاستلام فقط */
export function canReview(o: Pick<Order, 'status'>): boolean {
  return o.status === 'delivered';
}

/** حدث جديد في السجل الزمني */
export function makeEvent(type: OrderEvent['type'], text: string, by: { uid: string; name: string }, at = Date.now()): OrderEvent {
  return { at, type, text: text.slice(0, 300), by: by.uid, byName: (by.name || '').slice(0, 80) };
}

/** كود الطلب: 6 أحرف وأرقام بدون الأحرف الملتبسة */
export function makeOrderCode(rand: () => number = Math.random): string {
  const A = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  return Array.from({ length: 6 }, () => A[Math.floor(rand() * A.length)]).join('');
}

export interface OrderFilter {
  q?: string;
  stage?: OrderStage | 'all' | 'open';
  payment?: PaymentMethod | 'all';
  city?: string;
  from?: number | null;
  to?: number | null;
  sort?: 'new' | 'old';
}

/** بحث وفلترة الطلبات: رقم الطلب، الكود، اسم العميل، الهاتف */
export function filterOrders(orders: Order[], f: OrderFilter): Order[] {
  const q = normalizeArabic(f.q ?? '').replace(/\s+/g, ' ');
  const digits = q.replace(/[^0-9]/g, '');
  let list = orders.filter((o) => {
    const st = orderStage(o);
    if (f.stage === 'open' && (st === 'delivered' || st === 'cancelled')) return false;
    if (f.stage && f.stage !== 'all' && f.stage !== 'open' && st !== f.stage) return false;
    if (f.payment && f.payment !== 'all' && o.payment !== f.payment) return false;
    if (f.city && o.delivery.city !== f.city) return false;
    if (f.from != null && o.createdAt < f.from) return false;
    if (f.to != null && o.createdAt > f.to) return false;
    if (!q) return true;
    const hay = normalizeArabic(`${o.number} ${o.code ?? ''} ${o.delivery.name} ${o.delivery.phone} ${o.phone2 ?? ''}`);
    const hayDigits = `${o.number}${o.delivery.phone}${o.phone2 ?? ''}`.replace(/[^0-9]/g, '');
    return hay.includes(q) || (digits.length >= 3 && hayDigits.includes(digits));
  });
  list = [...list].sort((a, b) => (f.sort === 'old' ? a.createdAt - b.createdAt : b.createdAt - a.createdAt));
  return list;
}

export function stageCounts(orders: Order[]): Record<OrderStage, number> {
  const c = Object.fromEntries(STAGES.map((s) => [s, 0])) as Record<OrderStage, number>;
  for (const o of orders) c[orderStage(o)]++;
  return c;
}

/* ------------------------------------------------------------------ */
/* الصلاحيات                                                            */
/* ------------------------------------------------------------------ */
export const ALL_PERMS: Perm[] = ['orders', 'payments', 'products', 'stock', 'customers', 'marketing', 'settings', 'reports'];

export const PERM_LABEL: Record<Perm, string> = {
  orders: 'إدارة الطلبات',
  payments: 'مراجعة التحويلات المصرفية',
  products: 'المنتجات والتصنيفات',
  stock: 'المخزون وطلبات التوفر',
  customers: 'العملاء',
  marketing: 'المحتوى والتسويق والخصومات',
  settings: 'التوصيل وطرق الدفع وإعدادات المتجر',
  reports: 'التقارير وسجل النشاط',
};

/** الصلاحيات الافتراضية لكل دور (نفس القيم في قواعد الأمان) */
export function defaultPerms(role: Role): Perm[] {
  if (role === 'owner' || role === 'admin') return [...ALL_PERMS];
  if (role === 'staff') return ['orders', 'stock'];
  return [];
}

export function permsOf(u: Pick<UserProfile, 'role' | 'perms'> | null | undefined): Perm[] {
  if (!u || u.role === 'customer') return [];
  if (u.role === 'owner') return [...ALL_PERMS];
  return u.perms ?? defaultPerms(u.role);
}

export function can(u: Pick<UserProfile, 'role' | 'perms'> | null | undefined, p: Perm): boolean {
  return permsOf(u).includes(p);
}

/* ------------------------------------------------------------------ */
/* الاقتراحات والتقييمات والعناوين                                       */
/* ------------------------------------------------------------------ */
/** منتجات مشابهة: نفس التصنيف أولاً ثم المقترحة */
export function similarProducts(p: Product, all: Product[], n = 6): Product[] {
  const pool = all.filter((x) => x.active && x.id !== p.id && isAvailable(x));
  const same = pool.filter((x) => x.categoryId === p.categoryId);
  const rest = pool.filter((x) => x.categoryId !== p.categoryId).sort((a, b) => Number(!!b.suggested || b.featured) - Number(!!a.suggested || a.featured));
  return [...same, ...rest].slice(0, n);
}

/** منتجات تكمل السلة: من تصنيفات أخرى، المقترحة والمميزة أولاً، وليست في السلة */
export function complementProducts(lines: CartLine[], all: Product[], n = 6): Product[] {
  const inCart = new Set(lines.map((l) => l.productId));
  const cats = new Set(all.filter((p) => inCart.has(p.id)).map((p) => p.categoryId));
  const pool = all.filter((p) => p.active && !inCart.has(p.id) && isAvailable(p));
  const score = (p: Product) => (p.suggested ? 4 : 0) + (p.featured ? 2 : 0) + (cats.has(p.categoryId) ? 0 : 1);
  return [...pool].sort((a, b) => score(b) - score(a) || b.createdAt - a.createdAt).slice(0, n);
}

export function ratingSummary(reviews: Pick<Review, 'rating'>[]): { avg: number; count: number } {
  if (!reviews.length) return { avg: 0, count: 0 };
  return { avg: Math.round((reviews.reduce((s, r) => s + r.rating, 0) / reviews.length) * 10) / 10, count: reviews.length };
}

export function validateAddress(a: Omit<Address, 'id'>): Partial<Record<keyof Address, string>> {
  const e: Partial<Record<keyof Address, string>> = {};
  if (a.name.trim().length < 3) e.name = 'أدخل اسم المستلم';
  if (!isValidPhone(a.phone)) e.phone = 'رقم الهاتف غير صحيح، أدخله بالصيغة 0912345678';
  if (a.city.trim().length < 2) e.city = 'يُرجى اختيار المدينة';
  if (a.address.trim().length < 5) e.address = 'أدخل العنوان بتفاصيل كافية لتسهيل التوصيل';
  return e;
}

/** يبحث في المدن بالعربية دون حساسية للهمزات والتاء المربوطة */
export function searchCities(cities: City[], q: string): City[] {
  const t = normalizeArabic(q);
  return t ? cities.filter((c) => normalizeArabic(c.name).includes(t)) : cities;
}

/* ------------------------------------------------------------------ */
/* التقارير المالية                                                      */
/* ------------------------------------------------------------------ */
export interface FinanceReport {
  orders: number;
  newOrders: number;
  completed: number;
  cancelled: number;
  /** صافي المبيعات (المنتجات بعد الخصم) للطلبات غير الملغاة */
  sales: number;
  delivery: number;
  /** نقداً: طلبات الدفع عند الاستلام المستلمة */
  cashCollected: number;
  transfersConfirmed: number;
  transfersPending: number;
  discounts: number;
}

export function financeReport(orders: Order[], from: number | null, to: number | null): FinanceReport {
  const r: FinanceReport = { orders: 0, newOrders: 0, completed: 0, cancelled: 0, sales: 0, delivery: 0, cashCollected: 0, transfersConfirmed: 0, transfersPending: 0, discounts: 0 };
  const round = (n: number) => Math.round(n * 100) / 100;
  for (const o of orders) {
    if (from != null && o.createdAt < from) continue;
    if (to != null && o.createdAt > to) continue;
    r.orders++;
    if (o.status === 'cancelled') { r.cancelled++; continue; }
    if (o.status === 'new') r.newOrders++;
    if (o.status === 'delivered') r.completed++;
    const net = o.subtotal - (o.discount ?? 0);
    const total = net + (o.deliveryFee ?? 0);
    r.sales += net; r.delivery += o.deliveryFee ?? 0; r.discounts += o.discount ?? 0;
    const ps = paymentStatusOf(o);
    if (o.payment === 'cod' && o.status === 'delivered') r.cashCollected += total;
    if (o.payment === 'bank' && ps === 'paid') r.transfersConfirmed += total;
    if (o.payment === 'bank' && ps === 'pending_review') r.transfersPending += total;
  }
  for (const k of ['sales', 'delivery', 'cashCollected', 'transfersConfirmed', 'transfersPending', 'discounts'] as const) r[k] = round(r[k]);
  return r;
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
  if (f.name.trim().length < 3) e.name = 'أدخل اسمك الكامل (3 أحرف على الأقل)';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(f.email.trim())) e.email = 'أدخل بريداً إلكترونياً صحيحاً، مثل name@gmail.com';
  if (f.password.length < 6) e.password = 'يجب ألا تقل كلمة المرور عن 6 أحرف';
  if (!f.phone.trim()) e.phone = 'رقم الهاتف مطلوب';
  else if (!isValidPhone(f.phone)) e.phone = 'رقم الهاتف غير صحيح، أدخله بالصيغة 0912345678';
  if (!f.cityId) e.cityId = 'يُرجى اختيار مدينتك';
  else if (f.cityId === 'other' && f.cityOther.trim().length < 2) e.cityOther = 'أدخل اسم مدينتك';
  return e;
}

/** تنبيهات للإدارة: أسعار في الطلب تختلف عن أسعار المنتجات الحالية أو مجموع غير مطابق */
export function orderPriceIssues(o: Pick<Order, 'lines' | 'subtotal'>, products: Product[]): string[] {
  // ملاحظة: الخصم تتحقق منه قواعد الأمان مقابل الكود نفسه
  const issues: string[] = [];
  for (const l of o.lines) {
    const p = products.find((x) => x.id === l.productId);
    if (!p) issues.push(`«${l.name}» غير موجود في الكتالوج الحالي`);
    else if (p.price !== l.price) issues.push(`سعر «${l.name}» في الطلب ${formatPrice(l.price)} والسعر الحالي ${formatPrice(p.price)}`);
  }
  if (Math.abs(cartSubtotal(o.lines) - o.subtotal) > 0.001) issues.push(`المجموع المسجّل ${formatPrice(o.subtotal)} لا يطابق مجموع الأصناف ${formatPrice(cartSubtotal(o.lines))}`);
  return issues;
}

/* ------------------------------------------------------------------ */
/* صوت طلوبي: رسالة الشخصية حسب مرحلة الطلب                            */
/* ------------------------------------------------------------------ */
export type Mood =
  | 'wave' | 'happy' | 'celebrate' | 'shop' | 'search' | 'think' | 'wait' | 'review'
  | 'prepare' | 'ship' | 'deliver' | 'fix' | 'quiet' | 'love' | 'secure' | 'sorry';

export interface StageVoice { mood: Mood; title: string; text: string }

/** ما يقوله طلوبي للعميل في كل مرحلة من مراحل طلبه */
export function stageVoice(o: Pick<Order, 'status' | 'payment' | 'paymentStatus' | 'deliveryFee' | 'cancelReason' | 'paymentNote'>): StageVoice {
  const st = orderStage(o);
  const cod = o.payment === 'cod';
  switch (st) {
    case 'new':
      return { mood: 'wait', title: 'تم استلام طلبك', text: o.deliveryFee == null
        ? 'سيتواصل معك فريقنا لتأكيد الطلب وتحديد رسوم التوصيل إلى مدينتك.'
        : 'سيتواصل معك فريقنا لتأكيد الطلب.' };
    case 'awaiting_proof':
      return paymentStatusOf(o) === 'rejected'
        ? { mood: 'fix', title: 'يلزم إعادة إرسال الإيصال', text: `${o.paymentNote ? `السبب: ${o.paymentNote}. ` : ''}يُرجى إرفاق صورة الإيصال الصحيحة أدناه لإعادة مراجعتها.` }
        : { mood: 'wait', title: 'بانتظار إيصال التحويل', text: 'يُرجى تحويل المبلغ وإرفاق صورة الإيصال أدناه لنراجع التحويل ونؤكد طلبك.' };
    case 'review':
      return { mood: 'review', title: 'التحويل قيد المراجعة', text: 'استلمنا الإيصال، وسنؤكد طلبك ونرسل لك إشعاراً فور التحقق من وصول المبلغ.' };
    case 'confirmed':
      return { mood: 'happy', title: 'تم تأكيد طلبك', text: 'سيبدأ تجهيز طلبك قريباً.' };
    case 'preparing':
      return { mood: 'prepare', title: 'طلبك قيد التجهيز', text: 'نعمل على تجهيز منتجاتك وتغليفها.' };
    case 'ready':
      return { mood: 'prepare', title: 'طلبك جاهز للشحن', text: 'سيُسلَّم طلبك إلى مندوب التوصيل قريباً.' };
    case 'shipping':
      return { mood: 'ship', title: 'طلبك في الطريق', text: cod && paymentStatusOf(o) !== 'paid'
        ? 'سيتصل بك مندوب التوصيل، يُرجى إبقاء هاتفك متاحاً وتجهيز المبلغ للدفع عند الاستلام.'
        : 'سيتصل بك مندوب التوصيل، يُرجى إبقاء هاتفك متاحاً.' };
    case 'delivered':
      return { mood: 'deliver', title: 'تم استلام الطلب', text: 'شكراً لتسوقك من طلوبي. يمكنك تقييم المنتجات أدناه.' };
    case 'cancelled':
      return { mood: 'sorry', title: 'تم إلغاء الطلب', text: `${o.cancelReason ? `السبب: ${o.cancelReason}. ` : ''}لأي استفسار، تواصل معنا عبر واتساب.` };
  }
}
