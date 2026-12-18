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

export interface Order {
  id: string;
  number: string;
  uid: string | null;
  lines: CartLine[];
  subtotal: number;
  delivery: DeliveryInfo;
  payment: 'cod';
  status: OrderStatus;
  hasPreorder: boolean;
  createdAt: number;
}

export interface UserProfile {
  uid: string;
  email: string;
  name: string;
  phone?: string;
  role: Role;
}
