export type Role = 'owner' | 'admin' | 'staff' | 'customer';

export interface Category {
  id: string;
  name: string;
  /** وصف قصير يظهر تحت اسم التصنيف */
  note?: string;
  image?: string;
  /** ترتيب العرض */
  order: number;
  /** أسلوب البطاقة */
  tone: 'cream' | 'dark' | 'brand';
}

export interface ProductVariant {
  id: string;
  name: string;
  /** لون العيّنة */
  hex?: string;
  /** صورة هذا اللون (اختياري) — يعرضها معرض الصور عند اختيار اللون */
  image?: string;
  stock: number;
}

export interface Product {
  id: string;
  name: string;
  description: string;
  categoryId: string;
  price: number;
  images: string[];
  variants: ProductVariant[];
  featured: boolean;
  /** منتج للحجز المسبق */
  preorder: boolean;
  /** مدة التوفر المتوقعة للحجز المسبق */
  preorderEta?: string;
  compatibleWith?: string;
  active: boolean;
  createdAt: number;
}

export interface CartLine {
  productId: string;
  variantId: string;
  name: string;
  variantName: string;
  price: number;
  image: string;
  qty: number;
  preorder: boolean;
}

export type OrderStatus = 'new' | 'confirmed' | 'preparing' | 'shipping' | 'delivered' | 'cancelled';

export interface DeliveryInfo {
  name: string;
  phone: string;
  city: string;
  address: string;
  notes?: string;
}

export type PaymentMethod = 'cod' | 'bank';
/** unpaid: لم يُدفع · pending_review: حوالة بانتظار مراجعة الإدارة · paid: تم التحقق · rejected: رُفض الإثبات */
export type PaymentStatus = 'unpaid' | 'pending_review' | 'paid' | 'rejected';

export interface Order {
  id: string;
  number: string;
  uid: string | null;
  lines: CartLine[];
  subtotal: number;
  delivery: DeliveryInfo;
  payment: PaymentMethod;
  status: OrderStatus;
  hasPreorder: boolean;
  createdAt: number;
  /* الحقول التالية أضيفت لاحقاً؛ الطلبات القديمة قد لا تحتويها */
  /** معرّف مدينة التوصيل المعتمدة، أو null عند «مدينة أخرى» */
  cityId?: string | null;
  /** سعر التوصيل المعتمد وقت الطلب (null = يُحدَّد لاحقاً من الإدارة) */
  deliveryFee?: number | null;
  /** الإجمالي = المجموع + التوصيل (null حتى يُحدَّد سعر التوصيل) */
  total?: number | null;
  paymentStatus?: PaymentStatus;
  transferRef?: string;
  hasProof?: boolean;
  /** ملاحظة الإدارة على الدفع (مثلاً سبب رفض الإثبات) */
  paymentNote?: string;
  /** كود الخصم المستخدم ('' بدون خصم) وقيمة الخصم بالدينار */
  couponCode?: string;
  discount?: number;
  /** عند الإلغاء: هل أُعيدت الكميات للمخزون؟ (false = بانتظار الإعادة) */
  restocked?: boolean;
  cancelledBy?: 'customer' | 'admin';
}

export type CouponType = 'percent' | 'fixed';

/** كود خصم (coupons/{CODE}) — يُنشأ من لوحة الإدارة */
export interface Coupon {
  code: string;
  type: CouponType;
  /** نسبة مئوية (1–100) أو مبلغ بالدينار */
  value: number;
  active: boolean;
  /** أقل مجموع للطلب لتطبيق الكود (0 = بدون حد) */
  minSubtotal: number;
  startAt: number | null;
  endAt: number | null;
  /** أقصى عدد استخدامات (0 = غير محدود) */
  maxUses: number;
  uses: number;
  lastOrder: string | null;
}

/** طلب «نبّهني لما يتوفر» — stockAlerts/{uid}__{productId}__{variantId} */
export interface StockAlert {
  id: string;
  uid: string;
  productId: string;
  variantId: string;
  productName: string;
  variantName: string;
  name: string;
  phone: string;
  createdAt: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  phone?: string;
  city?: string;
  cityId?: string | null;
  role: Role;
  /** false إذا لم يُنشأ ملف المستخدم في قاعدة البيانات بعد */
  hasProfile?: boolean;
}

/** مدينة توصيل معتمدة من لوحة الإدارة */
export interface City {
  id: string;
  name: string;
  /** سعر التوصيل بالدينار الليبي */
  fee: number;
  active: boolean;
  order: number;
}

/** إعدادات المتجر العامة (settings/public) — يقرأها الجميع ويعدّلها المدير */
export interface StoreSettings {
  payments: { cod: boolean; bank: boolean };
  contact: { whatsapp: string; instagram: string; facebook: string; tiktok: string };
  about: string;
  deliveryNote: string;
  pages: { privacy: string; terms: string; returns: string; faq: string };
}

/** بيانات الحساب المصرفي (settings/bank) — يقرأها المسجّلون ويعدّلها المالك فقط */
export interface BankDetails {
  bankName: string;
  accountName: string;
  accountNumber: string;
  iban: string;
  instructions: string;
}

/** إعلان في قسم «وصل حديثاً» بالصفحة الرئيسية */
export interface HomeAd {
  id: string;
  title: string;
  description: string;
  /** رابط صورة أو صورة مضغوطة (data URL) */
  image: string;
  buttonText: string;
  /** رابط داخلي يبدأ بـ / أو خارجي https:// */
  link: string;
  /** منتج مرتبط (له الأولوية على الرابط) */
  productId: string;
  active: boolean;
  order: number;
  /** بداية ونهاية فترة العرض (اختياري) — ms */
  startAt: number | null;
  endAt: number | null;
  createdAt: number;
}
