/** التقاط حدث تثبيت التطبيق مبكراً (يُطلق مرة واحدة عند تحميل الصفحة في أندرويد/كروم) */
export interface InstallPrompt extends Event { prompt: () => Promise<void>; userChoice: Promise<{ outcome: string }> }

let deferred: InstallPrompt | null = null;
const listeners = new Set<() => void>();

export function initPwa() {
  window.addEventListener('beforeinstallprompt', (e) => { e.preventDefault(); deferred = e as InstallPrompt; listeners.forEach((f) => f()); });
  window.addEventListener('appinstalled', () => { deferred = null; listeners.forEach((f) => f()); });
  // عامل الخدمة: يجعل المتجر قابلاً للتثبيت ويسرّع الفتح. في الإنتاج فقط.
  if ('serviceWorker' in navigator && import.meta.env.PROD) {
    window.addEventListener('load', () => { void navigator.serviceWorker.register('./sw.js').catch(() => undefined); });
  }
}

export const installPrompt = () => deferred;
export function onInstallChange(f: () => void) { listeners.add(f); return () => { listeners.delete(f); }; }
export const isStandalone = () => window.matchMedia?.('(display-mode: standalone)').matches || (navigator as unknown as { standalone?: boolean }).standalone === true;
export const isIos = () => /iphone|ipad|ipod/i.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
