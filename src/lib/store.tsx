import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getSettings, listCategories, listCities, listProducts, onUser } from './api';
import { addLine, cartCount, cartSubtotal, DEFAULT_SETTINGS, setLineQty } from './logic';
import type { CartLine, Category, City, Product, StoreSettings, UserProfile } from './types';

interface StoreValue {
  user: UserProfile | null;
  authReady: boolean;
  categories: Category[];
  products: Product[];
  cities: City[];
  settings: StoreSettings;
  catalogReady: boolean;
  catalogError: string | null;
  reloadCatalog: () => Promise<void>;
  reloadSettings: () => Promise<void>;
  /** سلة المستخدم المسجّل فقط — الزائر لا يملك سلة */
  cart: CartLine[];
  count: number;
  subtotal: number;
  /** يضيف للسلة؛ إن لم يكن المستخدم مسجّلاً يحفظ المنتج مؤقتاً ويُرجع false ليُحوَّل لتسجيل الدخول */
  addToCart: (line: CartLine, maxStock: number) => boolean;
  setQty: (productId: string, variantId: string, qty: number) => void;
  updateLine: (productId: string, variantId: string, patch: Partial<CartLine>) => void;
  clearCart: () => void;
  toast: string | null;
  showToast: (msg: string) => void;
}

const Ctx = createContext<StoreValue | null>(null);
const LEGACY_CART_KEY = 'talloubi-cart-v1';
const cartKey = (uid: string) => `${LEGACY_CART_KEY}:${uid}`;
/** منتج اختاره الزائر قبل تسجيل الدخول — يُضاف لسلته بعد الدخول مباشرة (في نفس الجلسة فقط) */
const PENDING_KEY = 'talloubi-pending-add';

function readCart(key: string): CartLine[] {
  try { const v = JSON.parse(localStorage.getItem(key) ?? '[]'); return Array.isArray(v) ? (v as CartLine[]) : []; } catch { return []; }
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [cities, setCities] = useState<City[]>([]);
  const [settings, setSettings] = useState<StoreSettings>(DEFAULT_SETTINGS);
  const [catalogReady, setCatalogReady] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>([]);
  const [toast, setToast] = useState<string | null>(null);
  const cartOwner = useRef<string | null>(null);

  useEffect(() => onUser((u) => { setUser(u); setAuthReady(true); }), []);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2600);
  }, []);

  // تحميل سلة المستخدم عند الدخول، وإفراغها من الذاكرة عند الخروج
  useEffect(() => {
    if (!authReady) return;
    const uid = user?.uid ?? null;
    if (uid === cartOwner.current) return;
    cartOwner.current = uid;
    if (!uid) { setCart([]); localStorage.removeItem(LEGACY_CART_KEY); return; }
    let lines = readCart(cartKey(uid));
    // سلة قديمة من قبل اشتراط الحساب: تُنقل لأول حساب يسجّل الدخول على هذا الجهاز ثم تُحذف
    const legacy = readCart(LEGACY_CART_KEY);
    if (legacy.length) { for (const l of legacy) lines = addLine(lines, l, l.qty); localStorage.removeItem(LEGACY_CART_KEY); }
    try {
      const pending = JSON.parse(sessionStorage.getItem(PENDING_KEY) ?? 'null') as { line: CartLine; max: number } | null;
      if (pending?.line) { lines = addLine(lines, pending.line, pending.max); showToast('أضفنا المنتج الذي اخترته إلى سلتك ✓'); }
    } catch { /* تجاهل */ }
    sessionStorage.removeItem(PENDING_KEY);
    setCart(lines);
  }, [user, authReady, showToast]);

  useEffect(() => {
    if (cartOwner.current && user?.uid === cartOwner.current) localStorage.setItem(cartKey(cartOwner.current), JSON.stringify(cart));
  }, [cart, user]);

  const reloadCatalog = useCallback(async () => {
    try {
      const [c, p, ci] = await Promise.all([listCategories(), listProducts(), listCities()]);
      setCategories(c); setProducts(p); setCities(ci); setCatalogError(null);
    } catch {
      setCatalogError('تعذّر تحميل المنتجات. تحقق من الاتصال وحاول مجدداً.');
    } finally { setCatalogReady(true); }
  }, []);
  const reloadSettings = useCallback(async () => {
    try { setSettings(await getSettings()); } catch { /* تبقى الإعدادات الافتراضية */ }
  }, []);
  useEffect(() => { void reloadCatalog(); void reloadSettings(); }, [reloadCatalog, reloadSettings]);

  const addToCart = useCallback((line: CartLine, max: number) => {
    if (!user) {
      sessionStorage.setItem(PENDING_KEY, JSON.stringify({ line, max }));
      return false;
    }
    setCart((c) => addLine(c, line, max));
    return true;
  }, [user]);

  const value = useMemo<StoreValue>(() => ({
    user, authReady, categories, products, cities, settings, catalogReady, catalogError, reloadCatalog, reloadSettings,
    cart: user ? cart : [], count: user ? cartCount(cart) : 0, subtotal: user ? cartSubtotal(cart) : 0,
    addToCart,
    setQty: (pid, vid, q) => setCart((c) => setLineQty(c, pid, vid, q)),
    updateLine: (pid, vid, patch) => setCart((c) => c.map((l) => (l.productId === pid && l.variantId === vid ? { ...l, ...patch } : l))),
    clearCart: () => setCart([]),
    toast, showToast,
  }), [user, authReady, categories, products, cities, settings, catalogReady, catalogError, reloadCatalog, reloadSettings, cart, addToCart, toast, showToast]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore outside StoreProvider');
  return v;
}
