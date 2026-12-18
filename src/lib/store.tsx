import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { listCategories, listProducts, onUser } from './api';
import { addLine, cartCount, cartSubtotal, setLineQty } from './logic';
import type { CartLine, Category, Product, UserProfile } from './types';

interface StoreValue {
  user: UserProfile | null;
  authReady: boolean;
  categories: Category[];
  products: Product[];
  catalogReady: boolean;
  catalogError: string | null;
  reloadCatalog: () => Promise<void>;
  cart: CartLine[];
  count: number;
  subtotal: number;
  addToCart: (line: CartLine, maxStock: number) => void;
  setQty: (productId: string, variantId: string, qty: number) => void;
  clearCart: () => void;
  toast: string | null;
  showToast: (msg: string) => void;
}

const Ctx = createContext<StoreValue | null>(null);
const CART_KEY = 'talloubi-cart-v1';

export function StoreProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserProfile | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [categories, setCategories] = useState<Category[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [catalogReady, setCatalogReady] = useState(false);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const [cart, setCart] = useState<CartLine[]>(() => {
    try { return JSON.parse(localStorage.getItem(CART_KEY) ?? '[]') as CartLine[]; } catch { return []; }
  });
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => onUser((u) => { setUser(u); setAuthReady(true); }), []);
  useEffect(() => { localStorage.setItem(CART_KEY, JSON.stringify(cart)); }, [cart]);

  const reloadCatalog = useCallback(async () => {
    try {
      const [c, p] = await Promise.all([listCategories(), listProducts()]);
      setCategories(c); setProducts(p); setCatalogError(null);
    } catch {
      setCatalogError('تعذّر تحميل المنتجات. تحقق من الاتصال وحاول مجدداً.');
    } finally { setCatalogReady(true); }
  }, []);
  useEffect(() => { void reloadCatalog(); }, [reloadCatalog]);

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    window.setTimeout(() => setToast((t) => (t === msg ? null : t)), 2400);
  }, []);

  const value = useMemo<StoreValue>(() => ({
    user, authReady, categories, products, catalogReady, catalogError, reloadCatalog,
    cart, count: cartCount(cart), subtotal: cartSubtotal(cart),
    addToCart: (line, max) => setCart((c) => addLine(c, line, max)),
    setQty: (pid, vid, q) => setCart((c) => setLineQty(c, pid, vid, q)),
    clearCart: () => setCart([]),
    toast, showToast,
  }), [user, authReady, categories, products, catalogReady, catalogError, reloadCatalog, cart, toast, showToast]);

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useStore(): StoreValue {
  const v = useContext(Ctx);
  if (!v) throw new Error('useStore outside StoreProvider');
  return v;
}
