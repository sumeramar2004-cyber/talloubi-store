/** التقاط حدث تثبيت التطبيق مبكراً (يُطلق مرة واحدة عند تحميل الصفحة في أندرويد/كروم) */
export interface InstallPrompt extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();

export function initPwa() {
  // Safari على iOS يتجاهل user-scalable=no، فنمنع إيماءة القرص للتكبير مباشرة
  for (const ev of ['gesturestart', 'gesturechange', 'gestureend']) document.addEventListener(ev, (e) => e.preventDefault(), { passive: false });
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallPrompt; listeners.forEach((f) => f()); });
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((f) => f()); });
  // عامل الخدمة: يجعل المتجر قابلاً للتثبيت ويسرّع الفتح. في الإنتاج فقط.
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => { void navigator.serviceWorker.register('./sw.js').catch(() => undefined); });
  }
  if (import.meta.env.PROD) watchUpdates();
}

/* ------------------------------------------------------------------ */
/* اكتشاف الإصدار الأحدث: التطبيق المثبّت على الهاتف يبقى مفتوحاً في الخلفية */
/* ولا يعيد التحميل من نفسه، فنقارن ملف الواجهة الحالي بالمنشور عند كل عودة */
/* ------------------------------------------------------------------ */
const updateListeners = new Set<() => void>();
let updateReady = false;
let lastCheck = 0;
const scriptOf = (html: string) => html.match(/assets\/index-[\w-]+\.js/)?.[0] ?? null;

export async function checkForUpdate(): Promise<boolean> {
  if (updateReady) return true;
  const current = scriptOf(document.documentElement.outerHTML);
  if (!current) return false;
  try {
    const res = await fetch(`./index.html?check=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return false;
    const latest = scriptOf(await res.text());
    if (latest && latest !== current) { updateReady = true; updateListeners.forEach((f) => f()); }
  } catch { /* بدون اتصال: نحاول لاحقاً */ }
  return updateReady;
}

function watchUpdates() {
  const check = () => { if (Date.now() - lastCheck < 60_000) return; lastCheck = Date.now(); void checkForUpdate(); };
  document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') check(); });
  window.addEventListener('online', check);
  window.setInterval(check, 15 * 60_000);
}

export const isUpdateReady = () => updateReady;
export function onUpdateReady(f: () => void) { updateListeners.add(f); return () => { updateListeners.delete(f); }; }

export const installPrompt = () => deferred;
export function onInstallChange(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
