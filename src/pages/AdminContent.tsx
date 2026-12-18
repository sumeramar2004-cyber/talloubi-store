import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { Stars } from '../components/Stars';
import { useConfirm } from '../components/ConfirmDialog';
import { authErrorMessage, isConfigured, logAudit, saveSettings } from '../lib/api';
import {
  allReviews, backupSummary, deleteBroadcast, deleteReview, exportAll, listAudit, listBroadcasts, parseBackup, restoreBackup, saveBroadcast, type BackupData,
} from '../lib/api-extra';
import { decryptText, encryptText, isEncrypted } from '../lib/crypto';
import { financeReport, formatPrice, isSafeLink, normalizeArabic } from '../lib/logic';
import { useStore } from '../lib/store';
import type { AuditEntry, Broadcast, FaqItem, Review } from '../lib/types';
import { Field } from './Checkout';
import { SalesAdmin } from './AdminExtra';

const dt = (n: number) => new Date(n).toLocaleString('ar-LY', { dateStyle: 'medium', timeStyle: 'short' });
/** datetime-local بالتوقيت المحلي */
const toLocalInput = (n: number) => { const d = new Date(n - new Date(n).getTimezoneOffset() * 60000); return d.toISOString().slice(0, 16); };

/* ------------------------------------------------------------------ */
/* المحتوى: نص الرئيسية، الأسئلة الشائعة، الإشعارات التسويقية، التقييمات  */
/* ------------------------------------------------------------------ */
export function ContentAdmin() {
  return (
    <div className="stack">
      <HomeAndFaq />
      <BroadcastsAdmin />
      <ReviewsAdmin />
    </div>
  );
}

function HomeAndFaq() {
  const { settings, reloadSettings, showToast, actor } = useStore();
  const [home, setHome] = useState(settings.home);
  const [faqs, setFaqs] = useState<FaqItem[]>(settings.faqs);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setHome(settings.home); setFaqs(settings.faqs); }, [settings]);
  const setFaq = (i: number, p: Partial<FaqItem>) => setFaqs((x) => x.map((f, j) => (j === i ? { ...f, ...p } : f)));
  const move = (i: number, d: number) => setFaqs((x) => { const n = [...x]; const j = i + d; if (j < 0 || j >= n.length) return x; [n[i], n[j]] = [n[j], n[i]]; return n; });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const clean = faqs.map((f) => ({ q: f.q.trim(), a: f.a.trim() })).filter((f) => f.q && f.a);
    setBusy(true);
    try {
      await saveSettings({ ...settings, home: { title: home.title.trim(), subtitle: home.subtitle.trim() }, faqs: clean });
      await reloadSettings(); showToast('تم الحفظ');
      void logAudit(actor, { action: 'تعديل المحتوى', target: 'الرئيسية والأسئلة الشائعة', details: `${clean.length} سؤال` });
    } catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };

  return (
    <form className="form" onSubmit={save}>
      <div className="a-card pad stack sm-gap">
        <h3>واجهة الصفحة الرئيسية</h3>
        <p className="muted sm">اتركها فارغة لاستخدام العبارة الأصلية «نرتب تفاصيلك، لتتفرغ لطموحك».</p>
        <Field label="العنوان الرئيسي"><input maxLength={120} value={home.title} onChange={(e) => setHome({ ...home, title: e.target.value })} placeholder="نرتب تفاصيلك، لتتفرغ لطموحك." /></Field>
        <Field label="النص التعريفي"><input maxLength={300} value={home.subtitle} onChange={(e) => setHome({ ...home, subtitle: e.target.value })} placeholder="متجر شبابي لمستلزمات الدراسة…" /></Field>
      </div>
      <div className="a-card pad stack sm-gap">
        <h3>الأسئلة الشائعة <small className="muted">({faqs.length}/50)</small></h3>
        <p className="muted sm">تظهر في «مركز المساعدة». الأدلة الأساسية (الطلب، الدفع، التوصيل، التتبع، الإلغاء) موجودة تلقائياً.</p>
        {faqs.map((f, i) => (
          <div key={i} className="faq-edit">
            <Field label={`السؤال ${i + 1}`}><input maxLength={200} value={f.q} onChange={(e) => setFaq(i, { q: e.target.value })} /></Field>
            <Field label="الجواب"><textarea rows={2} maxLength={2000} value={f.a} onChange={(e) => setFaq(i, { a: e.target.value })} /></Field>
            <div className="row-btns tight">
              <button type="button" className="icon-btn sm" aria-label={`تحريك السؤال ${i + 1} للأعلى`} disabled={i === 0} onClick={() => move(i, -1)}>↑</button>
              <button type="button" className="icon-btn sm" aria-label={`تحريك السؤال ${i + 1} للأسفل`} disabled={i === faqs.length - 1} onClick={() => move(i, 1)}>↓</button>
              <button type="button" className="icon-btn sm danger" aria-label={`حذف السؤال ${i + 1}`} onClick={() => setFaqs((x) => x.filter((_, j) => j !== i))}><Icon name="trash" size={16} /></button>
            </div>
          </div>
        ))}
        {faqs.length < 50 && <button type="button" className="btn btn-outline btn-sm" onClick={() => setFaqs((x) => [...x, { q: '', a: '' }])}><Icon name="plus" size={16} /> إضافة سؤال</button>}
      </div>
      <button className="btn btn-brand btn-block" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ المحتوى'}</button>
    </form>
  );
}

const blankBroadcast = (): Broadcast => ({ id: '', title: '', body: '', link: '', type: 'promo', at: Date.now(), active: true, createdBy: '' });

function BroadcastsAdmin() {
  const { showToast, actor, products } = useStore();
  const [list, setList] = useState<Broadcast[] | null>(null);
  const [f, setF] = useState<Broadcast | null>(null);
  const [busy, setBusy] = useState(false);
  const [dialog, ask] = useConfirm();
  const load = useCallback(() => listBroadcasts(true).then(setList).catch(() => setList([])), []);
  useEffect(() => { void load(); }, [load]);
  const now = Date.now();

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f) return;
    if (!f.title.trim()) return showToast('اكتب عنوان الإشعار');
    if (f.link && (!isSafeLink(f.link) || f.link.startsWith('https://'))) return showToast('الرابط يجب أن يكون صفحة داخل المتجر مثل /shop');
    if (!f.id && (await ask({ title: 'إرسال إشعار لكل العملاء', confirmText: f.at > Date.now() + 60000 ? 'جدولة الإشعار' : 'إرسال',
      impact: [`«${f.title.trim()}»`, f.at > Date.now() + 60000 ? `يظهر للعملاء في ${dt(f.at)}` : 'يظهر فوراً في قسم الإشعارات لكل العملاء', 'يمكن إيقافه لاحقاً'] })) === false) return;
    setBusy(true);
    try { await saveBroadcast(f, actor); showToast('تم الحفظ'); setF(null); void load(); }
    catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };
  const remove = async (b: Broadcast) => {
    if ((await ask({ title: `حذف «${b.title}»`, danger: true, confirmText: 'حذف', impact: ['يختفي الإشعار من قسم الإشعارات عند كل العملاء'] })) === false) return;
    try { await deleteBroadcast(b.id); void load(); } catch (x) { showToast(authErrorMessage(x)); }
  };

  return (
    <div className="a-card pad stack sm-gap">
      {dialog}
      <div className="row-between"><h3>إشعارات تسويقية (عروض ومنتجات جديدة)</h3>
        {!f && <button className="btn btn-brand btn-sm" onClick={() => setF(blankBroadcast())}><Icon name="plus" size={16} /> إشعار جديد</button>}</div>
      {f && (
        <form className="form" onSubmit={save}>
          <div className="seg sm" role="group" aria-label="نوع الإشعار">
            <button type="button" className={f.type === 'promo' ? 'on' : ''} aria-pressed={f.type === 'promo'} onClick={() => setF({ ...f, type: 'promo' })}>عرض</button>
            <button type="button" className={f.type === 'product' ? 'on' : ''} aria-pressed={f.type === 'product'} onClick={() => setF({ ...f, type: 'product' })}>منتج جديد</button>
          </div>
          <Field label="العنوان"><input maxLength={120} value={f.title} onChange={(e) => setF({ ...f, title: e.target.value })} /></Field>
          <Field label="النص"><textarea rows={2} maxLength={500} value={f.body} onChange={(e) => setF({ ...f, body: e.target.value })} /></Field>
          {f.type === 'product' ? (
            <Field label="المنتج"><select value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })}>
              <option value="">بدون رابط</option>{products.map((p) => <option key={p.id} value={`/product/${p.id}`}>{p.name}</option>)}</select></Field>
          ) : <Field label="رابط داخلي (اختياري)"><input dir="ltr" placeholder="/shop" value={f.link} onChange={(e) => setF({ ...f, link: e.target.value })} /></Field>}
          <Field label="وقت الظهور (جدولة الحملة)"><input type="datetime-local" value={toLocalInput(f.at)} onChange={(e) => setF({ ...f, at: e.target.value ? new Date(e.target.value).getTime() : Date.now() })} /></Field>
          <label className="switch-row"><span>مفعّل</span><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /></label>
          <div className="row2"><button type="button" className="btn btn-outline" onClick={() => setF(null)}>إلغاء</button><button className="btn btn-brand" disabled={busy}>حفظ</button></div>
        </form>
      )}
      {list === null ? <div className="skel" /> : !list.length ? <p className="muted sm">لا توجد إشعارات تسويقية بعد.</p> : (
        <ul className="plain-list">
          {list.map((b) => (
            <li key={b.id} className="row-between">
              <span><strong>{b.title}</strong><br /><small className="muted">{!b.active ? 'موقوف' : b.at > now ? `مجدول: ${dt(b.at)}` : `ظهر: ${dt(b.at)}`}</small></span>
              <span className="row-btns tight">
                <button className="icon-btn sm" aria-label={`تعديل ${b.title}`} onClick={() => setF(b)}><Icon name="edit" size={16} /></button>
                <button className="icon-btn sm danger" aria-label={`حذف ${b.title}`} onClick={() => void remove(b)}><Icon name="trash" size={16} /></button>
              </span>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

function ReviewsAdmin() {
  const { showToast, actor, products } = useStore();
  const [list, setList] = useState<Review[] | null>(null);
  const [dialog, ask] = useConfirm();
  const load = useCallback(() => allReviews().then(setList).catch(() => setList([])), []);
  useEffect(() => { void load(); }, [load]);
  const name = (id: string) => products.find((p) => p.id === id)?.name ?? id;
  const remove = async (r: Review) => {
    if ((await ask({ title: 'حذف التقييم', danger: true, confirmText: 'حذف', impact: [`تقييم ${r.name} على «${name(r.productId)}»`, 'يختفي من صفحة المنتج نهائياً'] })) === false) return;
    try { await deleteReview(r.id, actor); showToast('حُذف التقييم'); void load(); } catch (x) { showToast(authErrorMessage(x)); }
  };
  return (
    <details className="a-card pad">
      {dialog}
      <summary><strong>تقييمات العملاء</strong> {list && <span className="muted sm">({list.length})</span>}</summary>
      <p className="muted sm">يكتبها العملاء بعد استلام الطلب فقط. يمكنك حذف المسيء منها.</p>
      {list === null ? <div className="skel" /> : (
        <ul className="plain-list">{list.slice(0, 100).map((r) => (
          <li key={r.id}>
            <div className="row-between"><strong>{name(r.productId)}</strong><Stars value={r.rating} /></div>
            <small className="muted">{r.name} · {dt(r.createdAt)}</small>
            {r.text && <p className="sm">{r.text}</p>}
            <button className="btn-link danger sm" onClick={() => void remove(r)}>حذف</button>
          </li>
        ))}</ul>
      )}
    </details>
  );
}

/* ------------------------------------------------------------------ */
/* التقارير                                                             */
/* ------------------------------------------------------------------ */
type Range = 'today' | '7' | '30' | 'month' | 'all' | 'custom';
function rangeOf(r: Range, from: string, to: string): [number | null, number | null] {
  const d = new Date(); d.setHours(0, 0, 0, 0);
  const day = 86400000;
  switch (r) {
    case 'today': return [d.getTime(), null];
    case '7': return [d.getTime() - 6 * day, null];
    case '30': return [d.getTime() - 29 * day, null];
    case 'month': return [new Date(d.getFullYear(), d.getMonth(), 1).getTime(), null];
    case 'custom': return [from ? new Date(`${from}T00:00:00`).getTime() : null, to ? new Date(`${to}T23:59:59.999`).getTime() : null];
    default: return [null, null];
  }
}

export function ReportsAdmin() {
  const { liveOrders } = useStore();
  const [range, setRange] = useState<Range>('30');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [f, t] = rangeOf(range, from, to);
  const r = useMemo(() => financeReport(liveOrders ?? [], f, t), [liveOrders, f, t]);
  const tiles: [string, string, string?][] = [
    ['إجمالي المبيعات', formatPrice(r.sales), 'المنتجات بعد الخصم، بدون الملغاة'],
    ['عدد الطلبات', String(r.orders)],
    ['جديدة', String(r.newOrders)],
    ['مكتملة', String(r.completed)],
    ['ملغاة', String(r.cancelled)],
    ['نقداً (محصّل)', formatPrice(r.cashCollected), 'دفع عند الاستلام — مستلمة'],
    ['تحويلات مؤكدة', formatPrice(r.transfersConfirmed)],
    ['تحويلات معلّقة', formatPrice(r.transfersPending), 'بانتظار المراجعة'],
    ['رسوم التوصيل', formatPrice(r.delivery)],
    ['الخصومات', formatPrice(r.discounts)],
  ];
  const csv = () => {
    const rows = [['البند', 'القيمة'], ...tiles.map(([k, v]) => [k, v])];
    const blob = new Blob(['\ufeff' + rows.map((x) => x.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n')], { type: 'text/csv;charset=utf-8' });
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `talloubi-report-${new Date().toISOString().slice(0, 10)}.csv`; a.click(); URL.revokeObjectURL(a.href);
  };
  if (!liveOrders) return <div className="skel tall" />;
  return (
    <div className="stack">
      <div className="chips" role="group" aria-label="الفترة">
        {([['today', 'اليوم'], ['7', '7 أيام'], ['30', '30 يوماً'], ['month', 'هذا الشهر'], ['all', 'الكل'], ['custom', 'فترة مخصصة']] as [Range, string][]).map(([k, l]) => (
          <button key={k} className={range === k ? 'chip on' : 'chip'} onClick={() => setRange(k)}>{l}</button>
        ))}
      </div>
      {range === 'custom' && <div className="row2">
        <Field label="من"><input type="date" value={from} onChange={(e) => setFrom(e.target.value)} /></Field>
        <Field label="إلى"><input type="date" value={to} onChange={(e) => setTo(e.target.value)} /></Field>
      </div>}
      <section className="tiles" aria-label="التقرير المالي">
        {tiles.map(([k, v, s]) => <div key={k} className="tile"><small>{k}</small><strong>{v}</strong>{s && <span>{s}</span>}</div>)}
      </section>
      <button className="btn btn-outline btn-sm" onClick={csv}><Icon name="download" size={16} /> تنزيل التقرير (CSV)</button>
      <details className="a-card pad"><summary><strong>إحصاءات المبيعات والمنتجات</strong></summary><SalesAdmin /></details>
      <AuditLog />
    </div>
  );
}

function AuditLog() {
  const [list, setList] = useState<AuditEntry[] | null>(null);
  const [q, setQ] = useState('');
  useEffect(() => { void listAudit().then(setList).catch(() => setList([])); }, []);
  const t = normalizeArabic(q.trim());
  const shown = (list ?? []).filter((a) => !t || normalizeArabic(`${a.name} ${a.action} ${a.target} ${a.details}`).includes(t));
  return (
    <div className="a-card pad stack sm-gap">
      <h3><Icon name="history" size={18} /> سجل نشاط الإدارة</h3>
      <div className="search"><Icon name="search" size={18} /><input type="search" aria-label="بحث في سجل النشاط" placeholder="اسم المشرف، العملية أو الطلب" value={q} onChange={(e) => setQ(e.target.value)} /></div>
      {list === null ? <div className="skel" /> : !shown.length ? <p className="muted sm">لا توجد عمليات مسجلة.</p> : (
        <ol className="audit">{shown.slice(0, 300).map((a) => (
          <li key={a.id}><strong>{a.action}</strong> · {a.target}{a.details ? <> — <span className="muted">{a.details}</span></> : null}<br /><small className="muted">{a.name || a.uid} · {dt(a.at)}</small></li>
        ))}</ol>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* النسخ الاحتياطي (المالك فقط)                                          */
/* ------------------------------------------------------------------ */
export function BackupAdmin() {
  const { showToast, actor, reloadCatalog, reloadSettings } = useStore();
  const [pw, setPw] = useState('');
  const [pw2, setPw2] = useState('');
  const [busy, setBusy] = useState<string | null>(null);
  const [loaded, setLoaded] = useState<BackupData | null>(null);
  const [rpw, setRpw] = useState('');
  const [fileText, setFileText] = useState<string | null>(null);
  const [fileName, setFileName] = useState('');
  const fileInput = useRef<HTMLInputElement>(null);
  const [dialog, ask] = useConfirm();

  const backup = async () => {
    if (pw.length < 8) return showToast('كلمة مرور النسخة 8 أحرف على الأقل');
    if (pw !== pw2) return showToast('كلمتا المرور غير متطابقتين');
    try {
      setBusy('جارٍ القراءة…');
      const data = await exportAll((n) => setBusy(`جارٍ نسخ ${n}…`));
      setBusy('جارٍ التشفير…');
      const enc = await encryptText(JSON.stringify(data), pw);
      const blob = new Blob([JSON.stringify(enc)], { type: 'application/json' });
      const a = document.createElement('a'); a.href = URL.createObjectURL(blob);
      a.download = `talloubi-backup-${new Date().toISOString().slice(0, 16).replace(/[:T]/g, '-')}.json`; a.click(); URL.revokeObjectURL(a.href);
      const n = backupSummary(data).reduce((s, x) => s + x.count, 0);
      await logAudit(actor, { action: 'نسخة احتياطية يدوية', target: 'كل البيانات', details: `${n} مستند` });
      showToast('تم تنزيل النسخة المشفرة ✓'); setPw(''); setPw2('');
    } catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(null); }
  };

  const openFile = async (f: File | undefined) => {
    if (!f) return;
    setLoaded(null); setFileName(f.name);
    setFileText(await f.text());
  };
  const unlock = async () => {
    if (!fileText) return;
    try {
      const raw: unknown = JSON.parse(fileText);
      const text = isEncrypted(raw) ? await decryptText(raw, rpw) : fileText;
      setLoaded(parseBackup(text));
    } catch (x) { showToast(x instanceof Error && x.message.includes('نسخة') ? x.message : 'كلمة المرور غير صحيحة أو الملف تالف'); }
  };
  const restore = async () => {
    if (!loaded) return;
    const total = backupSummary(loaded).reduce((s, x) => s + x.count, 0);
    const r = await ask({ title: 'استعادة النسخة الاحتياطية', danger: true, confirmText: 'استعادة', typeToConfirm: 'استعادة',
      impact: [`نسخة بتاريخ ${dt(loaded.createdAt)} — ${total} مستند`, 'تُكتب بيانات النسخة فوق البيانات الحالية بنفس المعرّفات (الطلبات، المنتجات، المخزون، الإعدادات…)',
        'ما أُضيف بعد تاريخ النسخة لا يُحذف', 'المخزون يعود لكمياته وقت النسخة', 'ننصح بأخذ نسخة جديدة قبل الاستعادة', 'سجل النشاط لا يُستعاد'] });
    if (r === false) return;
    try {
      setBusy('جارٍ الاستعادة…');
      const n = await restoreBackup(loaded, actor, (d, t) => setBusy(`جارٍ الاستعادة ${d}/${t}…`));
      showToast(`تمت الاستعادة (${n}) ✓`); setLoaded(null); setFileText(null); setRpw('');
      if (!isConfigured) window.location.reload(); else { await reloadCatalog(); await reloadSettings(); }
    } catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(null); }
  };

  return (
    <div className="stack">
      {dialog}
      <div className="a-card pad stack sm-gap">
        <h3><Icon name="backup" size={18} /> نسخة احتياطية يدوية</h3>
        <p className="muted sm">تُنزَّل كل بيانات المتجر (الطلبات، العملاء، المنتجات والصور، الإعدادات…) في ملف مشفّر بـ AES-256. احفظ كلمة المرور في مكان آمن: بدونها لا يمكن فتح الملف.</p>
        <Field label="كلمة مرور النسخة"><input type="password" autoComplete="new-password" value={pw} onChange={(e) => setPw(e.target.value)} /></Field>
        <Field label="تأكيد كلمة المرور"><input type="password" autoComplete="new-password" value={pw2} onChange={(e) => setPw2(e.target.value)} /></Field>
        <button className="btn btn-brand" disabled={!!busy} onClick={() => void backup()}><Icon name="download" size={18} /> {busy ?? 'إنشاء نسخة مشفرة وتنزيلها'}</button>
      </div>
      <div className="a-card pad stack sm-gap">
        <h3>النسخ التلقائي المجدول</h3>
        <p className="muted sm">تعمل نسخة مشفرة يومياً تلقائياً عبر GitHub Actions (مجاناً) وتُحفظ 90 يوماً في صفحة Actions بالمستودع. تحتاج مرة واحدة إضافة سر <code dir="ltr">BACKUP_PASSWORD</code> في إعدادات المستودع؛ وتُفتح ملفاتها من قسم الاستعادة هنا بنفس كلمة المرور.</p>
      </div>
      <div className="a-card pad stack sm-gap">
        <h3>استعادة نسخة</h3>
        <button className="btn btn-outline" onClick={() => fileInput.current?.click()}><Icon name="backup" size={18} /> {fileName || 'اختر ملف النسخة (.json)'}</button>
        <input ref={fileInput} type="file" accept="application/json,.json" hidden aria-label="ملف النسخة الاحتياطية" onChange={(e) => { void openFile(e.target.files?.[0]); e.target.value = ''; }} />
        {fileText && !loaded && <>
          <Field label="كلمة مرور النسخة"><input type="password" value={rpw} onChange={(e) => setRpw(e.target.value)} /></Field>
          <button className="btn btn-outline btn-sm" onClick={() => void unlock()}><Icon name="lock" size={16} /> فتح النسخة</button>
        </>}
        {loaded && (
          <>
            <p className="sm">نسخة بتاريخ <strong>{dt(loaded.createdAt)}</strong></p>
            <ul className="sm cols">{backupSummary(loaded).map((x) => <li key={x.name}>{x.name}: {x.count}</li>)}</ul>
            <button className="btn btn-danger" disabled={!!busy} onClick={() => void restore()}>{busy ?? 'استعادة هذه النسخة'}</button>
          </>
        )}
      </div>
    </div>
  );
}
