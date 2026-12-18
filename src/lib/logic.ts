import type { CartLine, DeliveryInfo, OrderStatus, Product, Role } from './types';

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
