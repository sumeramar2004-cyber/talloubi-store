import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { getFavorites, getSettings, listCategories, listCities, listProducts, onUser, saveFavorites, watchOrders } from './api';
import { addLine, cartCount, cartSubtotal, DEFAULT_SETTINGS, hasRole, paymentStatusOf, setLineQty } from './logic';
import type { CartLine, Category, City, Order, Product, StoreSettings, UserProfile } from './types';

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
  /** تم تحميل سلة المستخدم الحالي من الجهاز */
  cartReady: boolean;
  /** معرّفات المنتجات المفضّلة للمستخدم المسجّل */
  favorites: string[];
  /** يضيف أو يزيل من المفضّلة؛ يُرجع false للزائر */
  toggleFavorite: (productId: string) => boolean;
  /** للموظف فما فوق: كل الطلبات بتحديث مباشر (null أثناء التحميل) */
  liveOrders: Order[] | null;
  /** عدد ما يحتاج انتباه الإدارة: طلبات جديدة + حوالات بانتظار المراجعة */
  attention: { newOrders: number; reviews: number };
}

/** نغمة قصيرة عند وصول طلب جديد (بدون ملفات صوتية) */
function chime() {
  try {
    const Ctx = window.AudioContext ?? (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    const ac = new Ctx();
    [880, 1320].forEach((f, i) => {
      const o = ac.createOscillator(); const g = ac.createGain();
      o.frequency.value = f; o.type = 'sine';
      g.gain.setValueAtTime(0.0001, ac.currentTime + i * 0.18);
      g.gain.exponentialRampToValueAtTime(0.25, ac.currentTime + i * 0.18 + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, ac.currentTime + i * 0.18 + 0.3);
      o.connect(g).connect(ac.destination); o.start(ac.currentTime + i * 0.18); o.stop(ac.currentTime + i * 0.18 + 0.32);
    });
    window.setTimeout(() => void ac.close(), 1000);
  } catch { /* المتصفح يمنع الصوت قبل أي تفاعل */ }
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
  const [favorites, setFavorites] = useState<string[]>([]);
  const [liveOrders, setLiveOrders] = useState<Order[] | null>(null);
  const seenOrders = useRef<Set<string> | null>(null);
  const isStaff = hasRole(user?.role, 'staff');

  // المفضّلة: تُحمّل عند الدخول
  useEffect(() => {
    if (!user) { setFavorites([]); return; }
    let live = true; void getFavorites(user.uid).then((f) => { if (live) setFavorites(f); });
    return () => { live = false; };
  }, [user?.uid]); // eslint-disable-line react-hooks/exhaustive-deps

  // الطلبات المباشرة للإدارة + تنبيه صوتي عند وصول طلب جديد
  useEffect(() => {
    if (!isStaff) { setLiveOrders(null); seenOrders.current = null; return; }
    return watchOrders((list) => {
      const seen = seenOrders.current;
      if (seen) {
        const fresh = list.filter((o) => !seen.has(o.id) && o.status === 'new');
        if (fresh.length) { chime(); showToast(fresh.length === 1 ? `طلب جديد #${fresh[0].number}` : `${fresh.length} طلبات جديدة`); }
      }
      seenOrders.current = new Set(list.map((o) => o.id));
      setLiveOrders(list);
    }, () => setLiveOrders([]));
  }, [isStaff]); // eslint-disable-line react-hooks/exhaustive-deps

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

  const toggleFavorite = useCallback((id: string) => {
    if (!user) return false;
    setFavorites((f) => {
      const next = f.includes(id) ? f.filter((x) => x !== id) : [...f, id];
      void saveFavorites(user.uid, next).catch(() => showToast('تعذّر حفظ المفضّلة'));
      return next;
    });
    return true;
  }, [user, showToast]);

  const attention = useMemo(() => ({
    newOrders: liveOrders?.filter((o) => o.status === 'new').length ?? 0,
    reviews: liveOrders?.filter((o) => paymentStatusOf(o) === 'pending_review' && o.status !== 'cancelled').length ?? 0,
  }), [liveOrders]);

  // عنوان الصفحة يعرض عدد ما يحتاج انتباه الإدارة
  useEffect(() => {
    const n = attention.newOrders + attention.reviews;
    document.title = n ? `(${n}) طلوبي | TALLOUBI` : 'طلوبي | TALLOUBI';
  }, [attention]);

  // يصبح صحيحاً بعد أن يحمّل التأثير أعلاه سلة المستخدم الحالي (setCart يعيد الرسم)
  const cartReady = authReady && cartOwner.current === (user?.uid ?? null);
  const value = useMemo<StoreValue>(() => ({
    user, authReady, categories, products, cities, settings, catalogReady, catalogError, reloadCatalog, reloadSettings,
    cart: user ? cart : [], count: user ? cartCount(cart) : 0, subtotal: user ? cartSubtotal(cart) : 0,
    addToCart,
    setQty: (pid, vid, q) => setCart((c) => setLineQty(c, pid, vid, q)),
    updateLine: (pid, vid, patch) => setCart((c) => c.map((l) => (l.productId === pid && l.variantId === vid ? { ...l, ...patch } : l))),
    clearCart: () => setCart([]),
    toast, showToast, favorites, toggleFavorite, liveOrders, attention, cartReady,
  }), [cartReady, user, authReady, categories, products, cities, settings, catalogReady, catalogError, reloadCatalog, reloadSettings, cart, addToCart, toast, showToast, favorites, toggleFavorite, liveOrders, attention]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore outside StoreProvider');
  return v;
}
