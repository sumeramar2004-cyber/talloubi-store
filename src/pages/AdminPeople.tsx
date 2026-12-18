import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { useConfirm } from '../components/ConfirmDialog';
import { authErrorMessage, listUsers, setTeam } from '../lib/api';
import { getCustomerNote, saveCustomerNote, setBanned } from '../lib/api-extra';
import { ALL_PERMS, can, defaultPerms, formatPrice, normalizeArabic, PERM_LABEL, permsOf, STATUS_LABEL, whatsappLink } from '../lib/logic';
import { useStore } from '../lib/store';
import type { CustomerNote, Order, Perm, Role, UserProfile } from '../lib/types';

const ROLE_LABEL: Record<Role, string> = { owner: 'المالك', admin: 'مدير', staff: 'موظف', customer: 'عميل' };
const dShort = (n?: number) => (n ? new Date(n).toLocaleDateString('ar-LY', { dateStyle: 'medium' }) : '—');

function matches(u: UserProfile, q: string): boolean {
  const t = normalizeArabic(q.trim());
  if (!t) return true;
  const digits = t.replace(/[^0-9]/g, '');
  const hay = normalizeArabic(`${u.name ?? ''} ${u.email ?? ''} ${u.city ?? ''}`);
  const ph = `${u.phone ?? ''}${u.phone2 ?? ''}${(u.addresses ?? []).map((a) => a.phone).join('')}`.replace(/[^0-9]/g, '');
  return hay.includes(t) || (digits.length >= 3 && ph.includes(digits));
}

interface CustomerStats { orders: Order[]; spent: number; delivered: number; cancelled: number; last?: number }
function statsFor(uid: string, orders: Order[]): CustomerStats {
  const mine = orders.filter((o) => o.uid === uid).sort((a, b) => b.createdAt - a.createdAt);
  const done = mine.filter((o) => o.status === 'delivered');
  return {
    orders: mine,
    spent: done.reduce((s, o) => s + (o.total ?? o.subtotal - (o.discount ?? 0)), 0),
    delivered: done.length,
    cancelled: mine.filter((o) => o.status === 'cancelled').length,
    last: mine[0]?.createdAt,
  };
}

/* ------------------------------------------------------------------ */
/* العملاء                                                              */
/* ------------------------------------------------------------------ */
export function CustomersAdmin() {
  const { showToast, liveOrders } = useStore();
  const [list, setList] = useState<UserProfile[] | null>(null);
  const [q, setQ] = useState('');
  const [view, setView] = useState<'all' | 'banned' | 'buyers'>('all');
  const [open, setOpen] = useState<string | null>(null);
  const load = useCallback(() => listUsers().then(setList).catch((e) => { showToast(authErrorMessage(e)); setList([]); }), [showToast]);
  useEffect(() => { void load(); }, [load]);
  const orders = useMemo(() => liveOrders ?? [], [liveOrders]);
  const buyers = useMemo(() => new Set(orders.map((o) => o.uid)), [orders]);
  const customers = (list ?? []).filter((u) => u.role === 'customer');
  const shown = customers.filter((u) => matches(u, q)
    && (view !== 'banned' || u.banned) && (view !== 'buyers' || buyers.has(u.uid)))
    .sort((a, b) => (b.createdAt ?? 0) - (a.createdAt ?? 0));
  const nBanned = customers.filter((u) => u.banned).length;

  return (
    <>
      <div className="search"><Icon name="search" size={18} />
        <input type="search" aria-label="بحث في العملاء" placeholder="الاسم، البريد، الهاتف أو المدينة" value={q} onChange={(e) => setQ(e.target.value)} />
      </div>
      <div className="chips">
        <button className={view === 'all' ? 'chip on' : 'chip'} onClick={() => setView('all')}>الكل <b>{customers.length}</b></button>
        <button className={view === 'buyers' ? 'chip on' : 'chip'} onClick={() => setView('buyers')}>لديهم طلبات</button>
        <button className={view === 'banned' ? 'chip on' : 'chip'} onClick={() => setView('banned')}>محظورون <b>{nBanned}</b></button>
      </div>
      {liveOrders === null && <p className="muted sm">سجل الطلبات يظهر لمن لديه صلاحية الطلبات.</p>}
      {list === null ? <div className="skel" /> : !shown.length ? <p className="muted center">لا يوجد عملاء مطابقون.</p> : (
        <div className="stack">
          {shown.slice(0, 200).map((u) => {
            const st = statsFor(u.uid, orders);
            return (
              <div key={u.uid} className={u.banned ? 'a-card banned' : 'a-card'}>
                <button className="a-card-head" onClick={() => setOpen(open === u.uid ? null : u.uid)} aria-expanded={open === u.uid}>
                  <span><strong>{u.name || '—'}{u.banned && <small className="pill pill-dark"> محظور</small>}</strong><small dir="ltr" className="ltr-right">{u.phone || u.email}</small></span>
                  <span className="end"><strong>{st.orders.length} طلب</strong><small>{u.city || ''}</small></span>
                </button>
                {open === u.uid && <CustomerDetail u={u} st={st} onChanged={load} />}
              </div>
            );
          })}
        </div>
      )}
    </>
  );
}

function CustomerDetail({ u, st, onChanged }: { u: UserProfile; st: CustomerStats; onChanged: () => void }) {
  const { showToast, actor, user } = useStore();
  const [note, setNote] = useState<CustomerNote | null | undefined>(undefined);
  const [text, setText] = useState('');
  const [busy, setBusy] = useState(false);
  const [dialog, ask] = useConfirm();
  useEffect(() => {
    getCustomerNote(u.uid).then((n) => { setNote(n); setText(n?.note ?? ''); }).catch(() => setNote(null));
  }, [u.uid]);

  const ban = async () => {
    const to = !u.banned;
    const r = await ask({
      title: to ? `حظر ${u.name || u.email}` : `إلغاء حظر ${u.name || u.email}`, danger: to, confirmText: to ? 'حظر العميل' : 'إلغاء الحظر',
      impact: to ? ['لن يستطيع إنشاء طلبات جديدة', 'طلباته الحالية تبقى كما هي ويمكنه متابعتها', 'يُسجَّل الإجراء في سجل النشاط باسمك']
        : ['يستطيع الطلب من المتجر مجدداً', 'يُسجَّل الإجراء في سجل النشاط باسمك'],
    });
    if (r === false) return;
    setBusy(true);
    try { await setBanned(u, to, actor); showToast(to ? 'تم حظر العميل' : 'أُلغي الحظر'); onChanged(); }
    catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };
  const saveNote = async () => {
    setBusy(true);
    try { setNote(await saveCustomerNote(u.uid, text, actor)); showToast('حُفظت الملاحظة'); }
    catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };

  return (
    <div className="a-card-body">
      {dialog}
      <dl className="kv">
        <div><dt>البريد</dt><dd dir="ltr">{u.email || '—'}</dd></div>
        <div><dt>الهاتف الأساسي</dt><dd dir="ltr">{u.phone || '—'}</dd></div>
        {u.phone2 && <div><dt>رقم إضافي</dt><dd dir="ltr">{u.phone2}</dd></div>}
        <div><dt>المدينة</dt><dd>{u.city || '—'}</dd></div>
        <div><dt>تاريخ التسجيل</dt><dd>{dShort(u.createdAt)}</dd></div>
        <div><dt>آخر طلب</dt><dd>{dShort(st.last)}</dd></div>
        <div><dt>إجمالي المشتريات المستلمة</dt><dd>{formatPrice(st.spent)}</dd></div>
        <div><dt>طلبات مستلمة / ملغاة</dt><dd>{st.delivered} / {st.cancelled}</dd></div>
      </dl>
      {u.phone && <div className="row-btns">
        <a href={`tel:${u.phone}`} className="btn btn-outline btn-sm" dir="ltr">{u.phone}</a>
        <a href={whatsappLink(u.phone)} target="_blank" rel="noreferrer" className="btn btn-outline btn-sm"><Icon name="whatsapp" size={14} /> واتساب</a>
      </div>}
      {!!u.addresses?.length && (
        <details><summary>العناوين المحفوظة ({u.addresses.length})</summary>
          <ul className="sm">{u.addresses.map((a) => <li key={a.id}>{a.label ? `${a.label}: ` : ''}{a.name} · <span dir="ltr">{a.phone}</span> · {a.city} — {a.address}{a.id === u.defaultAddress ? ' (الافتراضي)' : ''}</li>)}</ul>
        </details>
      )}
      {st.orders.length > 0 && (
        <details><summary>سجل الطلبات ({st.orders.length})</summary>
          <ul className="sm order-mini">{st.orders.slice(0, 30).map((o) => (
            <li key={o.id}><Link to={`/invoice/${o.id}`} dir="ltr">#{o.number}</Link> · {dShort(o.createdAt)} · {STATUS_LABEL[o.status]} · {formatPrice(o.total ?? o.subtotal)}</li>
          ))}</ul>
        </details>
      )}
      <label className="field"><span>ملاحظات الإدارة (لا يراها العميل)</span>
        <textarea rows={2} maxLength={2000} value={text} onChange={(e) => setText(e.target.value)} disabled={note === undefined} />
        {note && <small className="muted">آخر تعديل {dShort(note.updatedAt)}{note.byName ? ` · ${note.byName}` : ''}</small>}
      </label>
      <div className="row2">
        <button className="btn btn-outline btn-sm" disabled={busy || note === undefined || text === (note?.note ?? '')} onClick={() => void saveNote()}>حفظ الملاحظة</button>
        {can(user, 'customers') && <button className={u.banned ? 'btn btn-outline btn-sm' : 'btn btn-outline btn-sm danger'} disabled={busy} onClick={() => void ban()}>
          {u.banned ? 'إلغاء الحظر' : 'حظر العميل'}</button>}
      </div>
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* الفريق والصلاحيات (المالك فقط)                                        */
/* ------------------------------------------------------------------ */
export function TeamAdmin() {
  const { showToast } = useStore();
  const [list, setList] = useState<UserProfile[] | null>(null);
  const [q, setQ] = useState('');
  const load = useCallback(() => listUsers().then(setList).catch((e) => { showToast(authErrorMessage(e)); setList([]); }), [showToast]);
  useEffect(() => { void load(); }, [load]);
  const team = (list ?? []).filter((u) => u.role !== 'customer');
  const found = q.trim().length >= 2 ? (list ?? []).filter((u) => u.role === 'customer' && matches(u, q)).slice(0, 10) : [];
  return (
    <div className="stack">
      <p className="muted sm">المالك يملك كل الصلاحيات دائماً. لكل مدير أو موظف اختر ما يستطيع الوصول إليه فقط. حساب العميل يُرقّى من البحث أدناه.</p>
      {list === null ? <div className="skel" /> : team.map((u) => <TeamMember key={u.uid} u={u} onSaved={load} />)}
      <div className="a-card pad stack sm-gap">
        <h3>إضافة عضو للفريق</h3>
        <div className="search"><Icon name="search" size={18} />
          <input type="search" aria-label="ابحث عن حساب لإضافته" placeholder="اكتب البريد أو الاسم أو الهاتف (يجب أن يكون مسجلاً)" value={q} onChange={(e) => setQ(e.target.value)} />
        </div>
        {q.trim().length >= 2 && !found.length && <p className="muted sm">لا يوجد حساب عميل مطابق. اطلب من الشخص إنشاء حساب أولاً.</p>}
        {found.map((u) => <TeamMember key={u.uid} u={u} onSaved={() => { setQ(''); void load(); }} />)}
      </div>
    </div>
  );
}

function TeamMember({ u, onSaved }: { u: UserProfile; onSaved: () => void }) {
  const { showToast, actor, user } = useStore();
  const [role, setRole] = useState<Role>(u.role);
  const [perms, setPerms] = useState<Perm[]>(permsOf(u));
  const [busy, setBusy] = useState(false);
  const [dialog, ask] = useConfirm();
  const me = u.uid === user?.uid;
  if (u.role === 'owner') {
    return <div className="a-card a-card-head"><span><strong>{u.name || '—'}{me ? ' (أنت)' : ''}</strong><small dir="ltr">{u.email}</small></span><span className="pill pill-brand-soft">المالك · كل الصلاحيات</span></div>;
  }
  const before = permsOf(u);
  const changed = role !== u.role || (role !== 'customer' && (perms.length !== before.length || perms.some((p) => !before.includes(p))));
  const pickRole = (r: Role) => { setRole(r); if (r !== 'customer' && u.role === 'customer') setPerms(defaultPerms(r)); };
  const toggle = (p: Perm) => setPerms((x) => (x.includes(p) ? x.filter((y) => y !== p) : [...x, p]));

  const save = async () => {
    const added = perms.filter((p) => !before.includes(p)); const removed = before.filter((p) => !perms.includes(p));
    const impact = role === 'customer'
      ? ['تُسحب كل صلاحيات الإدارة فوراً', 'يعود الحساب حساب عميل عادي']
      : [`الدور: ${ROLE_LABEL[u.role]} ← ${ROLE_LABEL[role]}`,
        ...(added.length ? [`يُمنح: ${added.map((p) => PERM_LABEL[p]).join('، ')}`] : []),
        ...(removed.length ? [`يُسحب: ${removed.map((p) => PERM_LABEL[p]).join('، ')}`] : []),
        ...(perms.includes('payments') ? ['⚠️ يستطيع تأكيد التحويلات المصرفية كمدفوعة'] : []),
        ...(perms.includes('customers') ? ['يرى بيانات العملاء وهواتفهم وعناوينهم'] : []),
        'لا يستطيع أبداً تعديل بيانات الحساب المصرفي أو الصلاحيات أو النسخ الاحتياطي (للمالك فقط)'];
    if ((await ask({ title: `تعديل صلاحيات ${u.name || u.email}`, impact, danger: role === 'customer', confirmText: 'حفظ الصلاحيات' })) === false) return;
    setBusy(true);
    try { await setTeam(u, role, role === 'customer' ? [] : perms, actor); showToast('تم تحديث الصلاحيات'); onSaved(); }
    catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
  };

  return (
    <div className="a-card pad stack sm-gap">
      {dialog}
      <div className="row-between">
        <span><strong>{u.name || '—'}</strong><br /><small dir="ltr" className="muted">{u.email}</small></span>
        <select aria-label={`دور ${u.email}`} value={role} disabled={me || busy} onChange={(e) => pickRole(e.target.value as Role)}>
          {(['customer', 'staff', 'admin'] as Role[]).map((r) => <option key={r} value={r}>{ROLE_LABEL[r]}</option>)}
        </select>
      </div>
      {role !== 'customer' && (
        <fieldset className="perm-grid" disabled={me || busy}>
          <legend className="sm muted">الصلاحيات</legend>
          {ALL_PERMS.map((p) => (
            <label key={p} className="check-row"><input type="checkbox" checked={perms.includes(p)} onChange={() => toggle(p)} /> <span>{PERM_LABEL[p]}</span></label>
          ))}
        </fieldset>
      )}
      {changed && <button className="btn btn-brand btn-sm" disabled={busy || (role !== 'customer' && !perms.length)} onClick={() => void save()}>
        {role !== 'customer' && !perms.length ? 'اختر صلاحية واحدة على الأقل' : 'حفظ التغييرات'}</button>}
    </div>
  );
}
