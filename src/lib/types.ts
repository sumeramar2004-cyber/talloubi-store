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
  /** مقاس أو خيار إضافي (اختياري) */
  size?: string;
  stock: number;
}

/** مواصفة منتج: «المقاس» ← «13 إنش» */
export interface ProductSpec { k: string; v: string }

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
  /** مواصفات المنتج (اختياري) */
  specs?: ProductSpec[];
  /** منتج مقترح: يظهر في «قد يعجبك أيضاً» */
  suggested?: boolean;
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

/** new: بانتظار التأكيد · ready: جاهز للشحن · shipping: في الطريق · delivered: تم الاستلام */
export type OrderStatus = 'new' | 'confirmed' | 'preparing' | 'ready' | 'shipping' | 'delivered' | 'cancelled';

/** حدث في السجل الزمني للطلب — يُضاف فقط ولا يُعدَّل */
export interface OrderEvent {
  at: number;
  /** created · status · payment · proof · fee · cancel · note */
  type: 'created' | 'status' | 'payment' | 'proof' | 'fee' | 'cancel' | 'note';
  text: string;
  by: string;
  byName: string;
}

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
  cancelReason?: string;
  /** كود قصير فريد للطلب (يظهر في الفاتورة وصفحة النجاح) */
  code?: string;
  /** السجل الزمني الكامل للطلب */
  history?: OrderEvent[];
  /** من أكّد الدفع ومتى */
  paidAt?: number | null;
  paidBy?: string;
  paidByName?: string;
  /** رقم هاتف إضافي للتوصيل */
  phone2?: string;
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

/** صلاحيات المسؤولين والموظفين (المالك يملكها كلها) */
export type Perm = 'orders' | 'payments' | 'products' | 'stock' | 'customers' | 'marketing' | 'settings' | 'reports';

/** عنوان توصيل محفوظ */
export interface Address {
  id: string;
  label: string;
  name: string;
  phone: string;
  cityId: string | null;
  city: string;
  address: string;
  notes: string;
}

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  phone?: string;
  /** رقم إضافي */
  phone2?: string;
  city?: string;
  cityId?: string | null;
  role: Role;
  /** صلاحيات المسؤول/الموظف (إن لم تُحدَّد تُستخدم صلاحيات الدور الافتراضية) */
  perms?: Perm[];
  addresses?: Address[];
  defaultAddress?: string;
  /** محظور من الطلب */
  banned?: boolean;
  createdAt?: number;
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
  /** الأسئلة الشائعة في مركز المساعدة */
  faqs: FaqItem[];
  /** نصوص الصفحة الرئيسية (فارغ = النص الافتراضي) */
  home: { title: string; subtitle: string };
}

export interface FaqItem { q: string; a: string }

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

/** إشعار لعميل — notifications/{id} */
export interface AppNotification {
  id: string;
  uid: string;
  title: string;
  body: string;
  /** رابط داخلي يبدأ بـ / */
  link: string;
  /** message = إشعار خاص ترسله الإدارة لعميل بعينه */
  type: 'order' | 'payment' | 'promo' | 'product' | 'stock' | 'message';
  /** كود خصم مرفق بالإشعار الخاص (اختياري) */
  code?: string;
  read: boolean;
  createdAt: number;
}

/** إشعار تسويقي عام لكل العملاء — broadcasts/{id} */
export interface Broadcast {
  id: string;
  title: string;
  body: string;
  link: string;
  type: 'promo' | 'product';
  /** وقت الظهور (يمكن جدولته) */
  at: number;
  active: boolean;
  createdBy: string;
}

/** تقييم منتج بعد الاستلام — reviews/{orderId}_{lineIndex} */
export interface Review {
  id: string;
  uid: string;
  name: string;
  orderId: string;
  productId: string;
  rating: number;
  text: string;
  createdAt: number;
}

/** سجل نشاط إداري — auditLog/{id} */
export interface AuditEntry {
  id: string;
  at: number;
  uid: string;
  name: string;
  action: string;
  target: string;
  details: string;
}

/** ملاحظة إدارية على عميل — customerNotes/{uid} */
export interface CustomerNote { note: string; updatedAt: number; by: string; byName: string }
