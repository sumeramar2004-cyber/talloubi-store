/** بعض المتصفحات أو الإطارات المعزولة تمنع localStorage؛ نستبدله بتخزين مؤقت في الذاكرة حتى لا يتعطل المتجر. */
function memoryStorage(): Storage {
  const m = new Map<string, string>();
  return {
    get length() { return m.size; },
    clear: () => m.clear(),
    getItem: (k) => (m.has(k) ? m.get(k)! : null),
    key: (i) => [...m.keys()][i] ?? null,
    removeItem: (k) => { m.delete(k); },
    setItem: (k, v) => { m.set(k, String(v)); },
  };
}

for (const name of ['localStorage', 'sessionStorage'] as const) {
  try {
    const s = window[name];
    s.setItem('__t', '1'); s.removeItem('__t');
  } catch {
    Object.defineProperty(window, name, { value: memoryStorage(), configurable: true });
  }
}
export {};
