import { useCallback, useEffect, useRef, useState } from 'react';
import { Icon } from '../components/Icon';
import { authErrorMessage, deleteAd, deleteCity, getBank, listAds, saveAd, saveBank, saveCity, saveSettings } from '../lib/api';
import { compressImage, ImageError } from '../lib/image';
import { bankReady, EMPTY_BANK, formatPrice, isHttpsUrl, isSafeLink, isValidFee, normalizeWhatsapp } from '../lib/logic';
import { useStore } from '../lib/store';
import type { BankDetails, City, HomeAd, StoreSettings } from '../lib/types';
import { Field } from './Checkout';
import { PAGE_TITLES } from './InfoPage';

/* ------------------------------------------------------------------ */
/* إدارة التوصيل: المدن وأسعارها                                         */
/* ------------------------------------------------------------------ */
const blankCity = (order: number): City => ({ id: '', name: '', fee: 0, active: true, order });

export function DeliveryAdmin() {
  const { cities, reloadCatalog, showToast } = useStore();
  const nextOrder = () => Math.max(0, ...cities.map((c) => c.order)) + 1;
  const [f, setF] = useState<City>(blankCity(nextOrder()));
  const [feeText, setFeeText] = useState('');
  const [busy, setBusy] = useState(false);
  const form = useRef<HTMLFormElement>(null);

  const edit = (c: City) => { setF(c); setFeeText(String(c.fee)); form.current?.scrollIntoView({ behavior: 'smooth' }); };
  const reset = () => { setF(blankCity(nextOrder() + 1)); setFeeText(''); };

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const name = f.name.trim();
    const fee = Number(feeText);
    if (name.length < 2) return showToast('اكتب اسم المدينة');
    if (feeText.trim() === '' || !isValidFee(fee)) return showToast('اكتب سعر توصيل صحيح بالدينار');
    if (cities.some((c) => c.id !== f.id && c.name.trim() === name)) return showToast('هذه المدينة موجودة في القائمة');
    setBusy(true);
    try { await saveCity({ ...f, name, fee }); showToast(f.id ? 'تم تعديل المدينة' : 'أُضيفت المدينة'); await reloadCatalog(); reset(); }
    catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };

  const toggle = async (c: City) => {
    try { await saveCity({ ...c, active: !c.active }); await reloadCatalog(); showToast(c.active ? 'عُطّلت المدينة' : 'فُعّلت المدينة'); }
    catch (x) { showToast(authErrorMessage(x)); }
  };

  const remove = async (c: City) => {
    if (!window.confirm(`حذف «${c.name}» من قائمة التوصيل؟\nالطلبات القديمة تحتفظ بسعر التوصيل المسجّل فيها ولن تتأثر.`)) return;
    try { await deleteCity(c.id); await reloadCatalog(); showToast('حُذفت المدينة'); if (f.id === c.id) reset(); }
    catch (x) { showToast(authErrorMessage(x)); }
  };

  return (
    <div className="stack">
      <p className="note sm">المدن المفعّلة تظهر للعميل عند التسجيل وإتمام الطلب، ويُضاف سعر توصيلها للإجمالي تلقائياً. سعر التوصيل يُحفظ داخل كل طلب، فتغيير السعر أو حذف المدينة لا يغيّر الطلبات القديمة. المدن لا تُضاف إلا من هنا.</p>
      {cities.length === 0 && <p className="muted">لا توجد مدن بعد. أضف أول مدينة وسعر توصيلها.</p>}
      {cities.map((c) => (
        <div key={c.id} className={c.active ? 'a-card city-row' : 'a-card city-row off'}>
          <span className="city-main"><strong>{c.name}</strong><small>{formatPrice(c.fee)} · ترتيب {c.order}{c.active ? '' : ' · معطّلة'}</small></span>
          <label className="mini-switch" title={c.active ? 'مفعّلة' : 'معطّلة'}>
            <input type="checkbox" checked={c.active} onChange={() => void toggle(c)} aria-label={`تفعيل ${c.name}`} />
          </label>
          <button className="icon-btn" aria-label={`تعديل ${c.name}`} onClick={() => edit(c)}><Icon name="edit" size={18} /></button>
          <button className="icon-btn" aria-label={`حذف ${c.name}`} onClick={() => void remove(c)}><Icon name="trash" size={18} /></button>
        </div>
      ))}
      <form ref={form} className="form a-card pad" onSubmit={save} noValidate>
        <h3>{f.id ? `تعديل «${f.name}»` : 'إضافة مدينة'}</h3>
        <Field label="اسم المدينة"><input value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} placeholder="مثال: طرابلس" /></Field>
        <div className="row2">
          <Field label="سعر التوصيل (د.ل)"><input type="number" inputMode="decimal" min={0} step="0.5" value={feeText} onChange={(e) => setFeeText(e.target.value)} /></Field>
          <Field label="الترتيب"><input type="number" inputMode="numeric" value={f.order} onChange={(e) => setF({ ...f, order: Number(e.target.value) || 0 })} /></Field>
        </div>
        <label className="switch-row"><span>مفعّلة (تظهر للعملاء)</span><input type="checkbox" checked={f.active} onChange={(e) => setF({ ...f, active: e.target.checked })} /></label>
        <div className="row2">
          {f.id ? <button type="button" className="btn btn-outline" onClick={reset}>إلغاء</button> : <span />}
          <button className="btn btn-brand" disabled={busy}>{busy ? 'جارٍ الحفظ…' : f.id ? 'حفظ التعديل' : 'إضافة المدينة'}</button>
        </div>
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* طرق الدفع وبيانات البنك                                              */
/* ------------------------------------------------------------------ */
export function PaymentsAdmin({ isOwner }: { isOwner: boolean }) {
  const { settings, reloadSettings, showToast } = useStore();
  const [bank, setBank] = useState<BankDetails>(EMPTY_BANK);
  const [loaded, setLoaded] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => { void getBank().then((b) => { setBank(b ?? EMPTY_BANK); setLoaded(true); }); }, []);

  const toggle = async (k: 'cod' | 'bank', v: boolean) => {
    const next: StoreSettings = { ...settings, payments: { ...settings.payments, [k]: v } };
    if (!next.payments.cod && !next.payments.bank && !window.confirm('تعطيل كل طرق الدفع يمنع العملاء من إتمام أي طلب. متابعة؟')) return;
    try { await saveSettings(next); await reloadSettings(); showToast('تم حفظ طرق الدفع'); } catch (x) { showToast(authErrorMessage(x)); }
  };

  const saveB = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try { await saveBank(bank); showToast('تم حفظ بيانات الحساب'); } catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };
  const set = (k: keyof BankDetails) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setBank({ ...bank, [k]: e.target.value });

  return (
    <div className="stack">
      <div className="a-card pad stack sm-gap">
        <h3>طرق الدفع المتاحة للعملاء</h3>
        <label className="switch-row"><span>الدفع عند الاستلام</span><input type="checkbox" checked={settings.payments.cod} onChange={(e) => void toggle('cod', e.target.checked)} /></label>
        <label className="switch-row"><span>التحويل المصرفي</span><input type="checkbox" checked={settings.payments.bank} onChange={(e) => void toggle('bank', e.target.checked)} /></label>
        {settings.payments.bank && loaded && !bankReady(bank) && <p className="alert sm">التحويل مفعّل لكنه لن يظهر للعملاء حتى يُدخل المالك اسم المصرف واسم صاحب الحساب ورقم الحساب أو IBAN.</p>}
        <p className="muted sm">طلبات التحويل تبقى «قيد المراجعة» حتى تؤكد وصول الحوالة من تبويب الطلبات.</p>
      </div>

      <form className="form a-card pad" onSubmit={saveB} noValidate>
        <h3>بيانات الحساب المصرفي</h3>
        {!isOwner && <p className="note sm">لحماية أموال المتجر، تعديل بيانات الحساب المصرفي متاح للمالك فقط.</p>}
        {!loaded ? <div className="skel" /> : (
          <fieldset disabled={!isOwner} className="plain">
            <Field label="اسم المصرف"><input value={bank.bankName} onChange={set('bankName')} /></Field>
            <Field label="اسم صاحب الحساب"><input value={bank.accountName} onChange={set('accountName')} /></Field>
            <Field label="رقم الحساب"><input dir="ltr" value={bank.accountNumber} onChange={set('accountNumber')} /></Field>
            <Field label="IBAN (اختياري)"><input dir="ltr" value={bank.iban} onChange={set('iban')} /></Field>
            <Field label="تعليمات التحويل (اختياري)"><textarea rows={3} value={bank.instructions} onChange={set('instructions')} placeholder="مثال: اكتب رقم الطلب في ملاحظة الحوالة" /></Field>
            {isOwner && <button className="btn btn-brand btn-block" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ بيانات الحساب'}</button>}
          </fieldset>
        )}
      </form>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* إدارة إعلانات الصفحة الرئيسية «وصل حديثاً»                             */
/* ------------------------------------------------------------------ */
const blankAd = (order: number): HomeAd => ({
  id: '', title: '', description: '', image: '', buttonText: 'تسوّق الآن', link: '', productId: '', active: true, order, startAt: null, endAt: null, createdAt: Date.now(),
});
const toDateInput = (ms: number | null) => (ms == null ? '' : new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 10));
const fromDateInput = (v: string, endOfDay: boolean) => (v ? new Date(`${v}T${endOfDay ? '23:59:59' : '00:00:00'}`).getTime() : null);

function adPeriod(a: HomeAd): string {
  const now = Date.now();
  if (a.endAt != null && a.endAt < now) return 'انتهت فترة العرض';
  if (a.startAt != null && a.startAt > now) return `يبدأ ${new Date(a.startAt).toLocaleDateString('ar-LY')}`;
  if (a.endAt != null) return `حتى ${new Date(a.endAt).toLocaleDateString('ar-LY')}`;
  return 'بدون فترة محددة';
}

export function AdsAdmin() {
  const { showToast } = useStore();
  const [list, setList] = useState<HomeAd[] | null>(null);
  const [edit, setEdit] = useState<HomeAd | null>(null);
  const load = useCallback(() => listAds(false).then(setList).catch((e) => { showToast(authErrorMessage(e)); setList([]); }), [showToast]);
  useEffect(() => { void load(); }, [load]);

  if (edit) return <AdForm ad={edit} onDone={async (saved) => { setEdit(null); if (saved) await load(); }} />;

  return (
    <div className="stack">
      <p className="note sm">هذه الإعلانات تظهر في قسم «وصل حديثاً» بالصفحة الرئيسية حسب الترتيب. الإعلان المخفي أو خارج فترة العرض لا يظهر للعملاء.</p>
      <button className="btn btn-brand btn-block" onClick={() => setEdit(blankAd((list?.length ?? 0) + 1))}><Icon name="plus" size={18} /> إعلان جديد</button>
      {list === null ? <div className="skel" /> : list.length === 0 ? <p className="muted">لا توجد إعلانات بعد. حتى تضيف إعلاناً، يعرض القسم بطاقة تلقائية عن أحدث منتج.</p> : list.map((a) => (
        <div key={a.id} className={a.active ? 'a-card ad-row' : 'a-card ad-row off'}>
          {a.image ? <img src={a.image} alt="" /> : <span className="ad-ph"><Icon name="megaphone" /></span>}
          <span className="city-main"><strong>{a.title}</strong><small>ترتيب {a.order} · {a.active ? 'ظاهر' : 'مخفي'} · {adPeriod(a)}</small></span>
          <label className="mini-switch"><input type="checkbox" checked={a.active} aria-label={`إظهار ${a.title}`} onChange={async () => {
            try { await saveAd({ ...a, active: !a.active }); await load(); showToast(a.active ? 'أُخفي الإعلان' : 'ظهر الإعلان'); } catch (x) { showToast(authErrorMessage(x)); }
          }} /></label>
          <button className="icon-btn" aria-label={`تعديل ${a.title}`} onClick={() => setEdit(a)}><Icon name="edit" size={18} /></button>
          <button className="icon-btn" aria-label={`حذف ${a.title}`} onClick={async () => {
            if (!window.confirm(`حذف إعلان «${a.title}»؟`)) return;
            try { await deleteAd(a.id); await load(); showToast('حُذف الإعلان'); } catch (x) { showToast(authErrorMessage(x)); }
          }}><Icon name="trash" size={18} /></button>
        </div>
      ))}
    </div>
  );
}

function AdForm({ ad, onDone }: { ad: HomeAd; onDone: (saved: boolean) => void }) {
  const { products, showToast } = useStore();
  const [f, setF] = useState<HomeAd>(ad);
  const [target, setTarget] = useState<'product' | 'link' | 'none'>(ad.productId ? 'product' : ad.link ? 'link' : ad.id ? 'none' : 'product');
  const [busy, setBusy] = useState(false);
  const [imgBusy, setImgBusy] = useState(false);
  const file = useRef<HTMLInputElement>(null);
  const up = (p: Partial<HomeAd>) => setF({ ...f, ...p });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!f.title.trim()) return showToast('اكتب عنوان الإعلان');
    const data: HomeAd = { ...f, productId: target === 'product' ? f.productId : '', link: target === 'link' ? f.link.trim() : '' };
    if (target === 'product' && !data.productId) return showToast('اختر المنتج المرتبط');
    if (target === 'link' && (!data.link || !isSafeLink(data.link))) return showToast('الرابط يجب أن يبدأ بـ / أو https://');
    if (data.image && !data.image.startsWith('data:image/') && !isHttpsUrl(data.image) && !data.image.startsWith('./')) return showToast('رابط الصورة يجب أن يبدأ بـ https://');
    if (data.startAt != null && data.endAt != null && data.endAt < data.startAt) return showToast('تاريخ النهاية قبل تاريخ البداية');
    setBusy(true);
    try { await saveAd(data); showToast('تم حفظ الإعلان'); onDone(true); } catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };

  return (
    <form className="form" onSubmit={save} noValidate>
      <h2>{ad.id ? 'تعديل الإعلان' : 'إعلان جديد'}</h2>
      <div className="ad-preview">
        {f.image ? <img src={f.image} alt="صورة الإعلان" /> : <span className="ad-ph"><Icon name="image" size={28} /></span>}
        <div className="row2">
          <input ref={file} type="file" accept="image/*" hidden onChange={async (e) => {
            const fl = e.target.files?.[0]; e.target.value = ''; if (!fl) return;
            setImgBusy(true);
            try { up({ image: await compressImage(fl, { maxDim: 1200, maxBytes: 350_000 }) }); }
            catch (x) { showToast(x instanceof ImageError ? x.message : 'تعذّر تجهيز الصورة'); } finally { setImgBusy(false); }
          }} />
          <button type="button" className="btn btn-outline btn-sm" disabled={imgBusy} onClick={() => file.current?.click()}><Icon name="image" size={16} /> {imgBusy ? 'جارٍ الضغط…' : 'رفع صورة'}</button>
          {f.image && <button type="button" className="btn btn-outline btn-sm" onClick={() => up({ image: '' })}><Icon name="trash" size={16} /> إزالة</button>}
        </div>
      </div>
      {!f.image.startsWith('data:') && <Field label="أو رابط صورة (https://)"><input dir="ltr" value={f.image} onChange={(e) => up({ image: e.target.value.trim() })} /></Field>}
      <Field label="العنوان"><input maxLength={120} value={f.title} onChange={(e) => up({ title: e.target.value })} /></Field>
      <Field label="الوصف (اختياري)"><textarea rows={2} maxLength={500} value={f.description} onChange={(e) => up({ description: e.target.value })} /></Field>
      <Field label="نص الزر"><input maxLength={40} value={f.buttonText} onChange={(e) => up({ buttonText: e.target.value })} /></Field>
      <Field label="الزر يفتح">
        <select value={target} onChange={(e) => setTarget(e.target.value as typeof target)}>
          <option value="product">منتج من المتجر</option>
          <option value="link">رابط</option>
          <option value="none">بدون زر</option>
        </select>
      </Field>
      {target === 'product' && (
        <Field label="المنتج المرتبط">
          <select value={f.productId} onChange={(e) => up({ productId: e.target.value })}>
            <option value="">اختر المنتج</option>
            {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </Field>
      )}
      {target === 'link' && <Field label="الرابط (داخلي مثل /preorders أو خارجي https://)"><input dir="ltr" value={f.link} onChange={(e) => up({ link: e.target.value })} placeholder="/shop" /></Field>}
      <div className="row2">
        <Field label="ترتيب العرض"><input type="number" inputMode="numeric" value={f.order} onChange={(e) => up({ order: Number(e.target.value) || 0 })} /></Field>
        <label className="switch-row"><span>ظاهر</span><input type="checkbox" checked={f.active} onChange={(e) => up({ active: e.target.checked })} /></label>
      </div>
      <div className="row2">
        <Field label="يبدأ في (اختياري)"><input type="date" value={toDateInput(f.startAt)} onChange={(e) => up({ startAt: fromDateInput(e.target.value, false) })} /></Field>
        <Field label="ينتهي في (اختياري)"><input type="date" value={toDateInput(f.endAt)} onChange={(e) => up({ endAt: fromDateInput(e.target.value, true) })} /></Field>
      </div>
      <div className="row2 gap-top">
        <button type="button" className="btn btn-outline" onClick={() => onDone(false)}>إلغاء</button>
        <button className="btn btn-brand" disabled={busy || imgBusy}>{busy ? 'جارٍ الحفظ…' : 'حفظ الإعلان'}</button>
      </div>
    </form>
  );
}

/* ------------------------------------------------------------------ */
/* التواصل، نبذة الفوتر، والصفحات                                       */
/* ------------------------------------------------------------------ */
export function StoreInfoAdmin() {
  const { settings, reloadSettings, showToast } = useStore();
  const [f, setF] = useState<StoreSettings>(settings);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setF(settings); }, [settings]);
  const contact = (k: keyof StoreSettings['contact']) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, contact: { ...f.contact, [k]: e.target.value.trim() } });

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const wa = f.contact.whatsapp ? normalizeWhatsapp(f.contact.whatsapp) : '';
    if (wa && !/^\d{9,15}$/.test(wa)) return showToast('رقم واتساب غير صحيح');
    for (const [k, label] of [['instagram', 'إنستغرام'], ['facebook', 'فيسبوك'], ['tiktok', 'تيك توك']] as const) {
      if (f.contact[k] && !isHttpsUrl(f.contact[k])) return showToast(`رابط ${label} يجب أن يبدأ بـ https://`);
    }
    setBusy(true);
    try { await saveSettings({ ...f, contact: { ...f.contact, whatsapp: wa } }); await reloadSettings(); showToast('تم الحفظ'); }
    catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };

  return (
    <form className="form" onSubmit={save} noValidate>
      <div className="a-card pad stack sm-gap">
        <h3>حسابات التواصل</h3>
        <p className="muted sm">يظهر في الفوتر فقط ما تملؤه هنا. اترك الحقل فارغاً لإخفائه.</p>
        <Field label="رقم واتساب"><input dir="ltr" inputMode="tel" value={f.contact.whatsapp} onChange={contact('whatsapp')} placeholder="2189XXXXXXXX" /></Field>
        <Field label="رابط إنستغرام"><input dir="ltr" value={f.contact.instagram} onChange={contact('instagram')} placeholder="https://instagram.com/…" /></Field>
        <Field label="رابط فيسبوك"><input dir="ltr" value={f.contact.facebook} onChange={contact('facebook')} placeholder="https://facebook.com/…" /></Field>
        <Field label="رابط تيك توك"><input dir="ltr" value={f.contact.tiktok} onChange={contact('tiktok')} placeholder="https://tiktok.com/@…" /></Field>
      </div>
      <div className="a-card pad stack sm-gap">
        <h3>نصوص الفوتر</h3>
        <Field label="نبذة قصيرة عن المتجر"><textarea rows={2} maxLength={1000} value={f.about} onChange={(e) => setF({ ...f, about: e.target.value })} /></Field>
        <Field label="معلومات التوصيل (اختياري)"><textarea rows={2} maxLength={1000} value={f.deliveryNote} onChange={(e) => setF({ ...f, deliveryNote: e.target.value })} /></Field>
      </div>
      <div className="a-card pad stack sm-gap">
        <h3>الصفحات</h3>
        <p className="muted sm">الصفحة الفارغة تظهر للعميل بعبارة «قريباً».</p>
        {(Object.keys(PAGE_TITLES) as (keyof StoreSettings['pages'])[]).map((k) => (
          <Field key={k} label={PAGE_TITLES[k]}><textarea rows={4} maxLength={20000} value={f.pages[k]} onChange={(e) => setF({ ...f, pages: { ...f.pages, [k]: e.target.value } })} /></Field>
        ))}
      </div>
      <button className="btn btn-brand btn-block" disabled={busy}>{busy ? 'جارٍ الحفظ…' : 'حفظ'}</button>
    </form>
  );
}
