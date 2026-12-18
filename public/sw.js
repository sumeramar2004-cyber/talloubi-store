// عامل خدمة بسيط لطلوبي: يجعل المتجر قابلاً للتثبيت ويسرّع الفتح.
// الصفحة: من الشبكة أولاً (لتصل التحديثات فوراً)، والملفات الثابتة ذات البصمة: من الذاكرة أولاً.
// لا يخزّن أي طلبات لـ Firebase أو بيانات العملاء.
const CACHE = 'talloubi-static-v2';

self.addEventListener('install', () => self.skipWaiting());
self.addEventListener('activate', (e) => {
  e.waitUntil(caches.keys().then((keys) => Promise.all(keys.filter((k) => k !== CACHE).map((k) => caches.delete(k)))).then(() => self.clients.claim()));
});

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);
  if (url.origin !== self.location.origin) return; // Firebase والخطوط: بدون تدخل
  if (req.mode === 'navigate') {
    // no-cache: يتحقق من الخادم في كل فتح فلا تبقى نسخة قديمة من الصفحة في ذاكرة المتصفح
    e.respondWith(fetch(req.url, { cache: 'no-cache', credentials: 'same-origin' }).then((res) => { const copy = res.clone(); caches.open(CACHE).then((c) => c.put('./', copy)); return res; })
      .catch(() => caches.match('./')));
    return;
  }
  if (/\/(assets|brand|products)\//.test(url.pathname)) {
    e.respondWith(caches.match(req).then((hit) => hit || fetch(req).then((res) => {
      if (res.ok) { const copy = res.clone(); caches.open(CACHE).then((c) => c.put(req, copy)); }
      return res;
    })));
  }
});
