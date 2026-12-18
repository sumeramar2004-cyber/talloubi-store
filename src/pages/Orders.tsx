import { useEffect, useMemo, useState } from 'react';
import { Link, Navigate, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { EmptyState, ProductCard } from '../components/ProductCard';
import { Img } from '../components/Img';
import { Talloubi } from '../components/Talloubi';
import { Stars } from '../components/Stars';
import { BankCard, ProofInputs } from '../components/Payment';
import { authErrorMessage, getBank, getOrder, submitPayment, watchMyOrders } from '../lib/api';
import { myReviews, reviewId, saveReview } from '../lib/api-extra';
import {
  canReview, complementProducts, customerStatus, formatPrice, invoiceAvailable, orderStage, PAYMENT_LABEL, paymentLabel, paymentStatusOf,
  stageVoice, STATUS_LABEL, STATUS_SHORT, STATUS_STEPS, whatsappLink,
} from '../lib/logic';
import { useStore } from '../lib/store';
import { WHATSAPP } from '../lib/firebase';
import type { BankDetails, Order, OrderEvent, Review } from '../lib/types';
import { OrderMoney } from './Account';

const dt = (ms: number) => new Date(ms).toLocaleString('ar-LY', { day: 'numeric', month: 'short', year: 'numeric', hour: 'numeric', minute: '2-digit' });

export function StatusPill({ o }: { o: Order }) {
  const st = orderStage(o);
  const cls = st === 'cancelled' ? 'pill pill-dark' : st === 'delivered' ? 'pill pill-ok' : 'pill pill-brand-soft';
  return <span className={cls}>{customerStatus(o)}</span>;
}

export function PayPill({ o }: { o: Order }) {
  const ps = paymentStatusOf(o);
  const cls = ps === 'paid' ? 'pill pill-ok' : ps === 'rejected' ? 'pill pill-dark' : ps === 'pending_review' ? 'pill pill-brand-soft' : 'pill pill-soft';
  return <span className={cls}>{paymentLabel(o)}</span>;
}

/** شريط مراحل الطلب */
export function Progress({ o }: { o: Order }) {
  if (o.status === 'cancelled') return null;
  const step = STATUS_STEPS.indexOf(o.status);
  return (
    <div className="progress" aria-label={`حالة الطلب: ${STATUS_LABEL[o.status]}`}>
      <div className="track">{STATUS_STEPS.map((s, i) => <span key={s} className={i <= step ? 'on' : ''} />)}</div>
      <div className="track-labels">{STATUS_STEPS.map((s) => <span key={s}>{STATUS_SHORT[s]}</span>)}</div>
    </div>
  );
}

/** السجل الزمني الكامل (الطلبات القديمة بلا سجل: حدث الإنشاء فقط) */
export function Timeline({ o, showBy = false }: { o: Order; showBy?: boolean }) {
  const events: OrderEvent[] = o.history?.length ? o.history : [{ at: o.createdAt, type: 'created', text: 'تم استلام الطلب', by: o.uid ?? '', byName: o.delivery.name }];
  const list = [...events].sort((a, b) => b.at - a.at);
  return (
    <ol className="timeline">
      {list.map((e, i) => (
        <li key={`${e.at}-${i}`} className={`ev ev-${e.type}${i === 0 ? ' now' : ''}`}>
          <span className="dot" aria-hidden="true" />
          <div><strong>{e.text}</strong><small>{dt(e.at)}{showBy && e.byName ? ` · ${e.byName}` : ''}</small></div>
        </li>
      ))}
    </ol>
  );
}

/** «طلباتي»: الطلب الحالي (السلة) + كل الطلبات السابقة والحالية */
export function MyOrders() {
  const { user, authReady, cart, cartReady } = useStore();
  const [params, setParams] = useSearchParams();
  const [orders, setOrders] = useState<Order[] | null>(null);
  const [err, setErr] = useState<string | null>(null);
  const tab = params.get('tab') === 'orders' || (!params.get('tab') && cartReady && !cart.length) ? 'orders' : 'cart';

  useEffect(() => {
    if (!user) return;
    return watchMyOrders(user.uid, setOrders, (e) => { setErr(authErrorMessage(e)); setOrders([]); });
  }, [user]);

  if (!authReady || (user && !cartReady)) return <div className="page"><div className="skel tall" /></div>;
  if (!user) return <Navigate to="/login?next=/orders&reason=cart" replace />;
  const open = orders?.filter((o) => o.status !== 'delivered' && o.status !== 'cancelled').length ?? 0;

  return (
    <div className="page fade">
      <div className="seg" role="tablist" aria-label="طلباتي">
        <button role="tab" aria-selected={tab === 'cart'} className={tab === 'cart' ? 'on' : ''} onClick={() => setParams({ tab: 'cart' }, { replace: true })}>
          طلبك الحالي{cart.length ? ` (${cart.reduce((s, l) => s + l.qty, 0)})` : ''}</button>
        <button role="tab" aria-selected={tab === 'orders'} className={tab === 'orders' ? 'on' : ''} onClick={() => setParams({ tab: 'orders' }, { replace: true })}>
          تتبّع الطلبات{open ? ` (${open})` : ''}</button>
      </div>
      {tab === 'cart' ? <CurrentOrder /> : (
        <>
          {err && <p className="alert">{err}</p>}
          {orders === null ? <div className="skel tall" /> : orders.length ? (
            <div className="stack">{orders.map((o) => <OrderCard key={o.id} o={o} />)}</div>
          ) : <EmptyState mood="wave" say="أهلاً بيك!" title="ما عندك طلبات بعد" text="أول طلب ليك يبان هنا، وطلوبي يتابعه معاك خطوة بخطوة لين يوصلك." action={<Link to="/shop" className="btn btn-brand">يلا نبدو التسوّق</Link>} />}
        </>
      )}
    </div>
  );
}

function OrderCard({ o }: { o: Order }) {
  const count = o.lines.reduce((s, l) => s + l.qty, 0);
  return (
    <Link to={`/orders/${o.id}`} className="order order-link press">
      <div className="order-top"><strong dir="ltr">#{o.number}</strong><StatusPill o={o} /></div>
      <div className="order-thumbs">
        {o.lines.slice(0, 4).map((l, i) => <Img key={i} src={l.image} alt="" />)}
        {o.lines.length > 4 && <span className="more">+{o.lines.length - 4}</span>}
      </div>
      <Progress o={o} />
      <div className="order-foot">
        <span className="muted sm">{dt(o.createdAt)} · {count} قطعة</span>
        <strong>{o.total != null ? formatPrice(o.total) : `${formatPrice(o.subtotal - (o.discount ?? 0))} +`}</strong>
      </div>
      {orderStage(o) === 'awaiting_proof' && <p className="note sm">باقي خطوة: أرفق صورة إيصال التحويل ←</p>}
    </Link>
  );
}

/** الطلب الحالي قبل الإرسال: مراجعة الكميات والأسعار + اقتراحات */
function CurrentOrder() {
  const { cart, subtotal, setQty, products, updateLine, catalogReady } = useStore();
  const nav = useNavigate();
  // مزامنة أسعار الطلب مع الأسعار الحالية في المتجر
  useEffect(() => {
    if (!catalogReady) return;
    for (const l of cart) {
      const p = products.find((x) => x.id === l.productId);
      if (p && p.price !== l.price) updateLine(l.productId, l.variantId, { price: p.price });
    }
  }, [catalogReady, products, cart, updateLine]);
  const suggest = useMemo(() => complementProducts(cart, products, 6), [cart, products]);

  if (!cart.length) {
    return (
      <>
        <EmptyState mood="shop" say="فاضي؟ نعبّوه!" title="طلبك الحالي فاضي" text="اكتشف منتجاتنا وحط اللي يعجبك هنا، تراجعه على راحتك قبل ما ترسله." action={<Link to="/shop" className="btn btn-brand">يلا نكتشف المنتجات</Link>} />
        {suggest.length > 0 && <Suggestions title="طلوبي يقترحلك" list={suggest} />}
      </>
    );
  }
  const over = cart.some((l) => !l.preorder && l.qty > (products.find((p) => p.id === l.productId)?.variants.find((v) => v.id === l.variantId)?.stock ?? l.qty));
  return (
    <>
      <ul className="lines">
        {cart.map((l) => {
          const stock = l.preorder ? 99 : products.find((p) => p.id === l.productId)?.variants.find((v) => v.id === l.variantId)?.stock ?? l.qty;
          return (
            <li key={`${l.productId}-${l.variantId}`} className="line">
              <Link to={`/product/${l.productId}`}><Img src={l.image} alt="" /></Link>
              <div className="line-body">
                <strong>{l.name}</strong>
                <small>{l.variantName}{l.preorder ? ' · حجز مسبق' : ''} · {formatPrice(l.price)} للقطعة</small>
                {!l.preorder && l.qty > stock && <small className="err">{stock > 0 ? `باقي ${stock} بس، نقّص الكمية باش تكمّل` : 'هذا الخيار خلص، احذفه باش تكمّل'}</small>}
                <div className="line-foot">
                  <span className="price">{formatPrice(l.price * l.qty)}</span>
                  <div className="line-acts">
                    <div className="qty sm">
                      <button aria-label="زيادة" onClick={() => setQty(l.productId, l.variantId, l.qty + 1)} disabled={l.qty >= stock}><Icon name="plus" size={16} /></button>
                      <span>{l.qty}</span>
                      <button aria-label="إنقاص" onClick={() => setQty(l.productId, l.variantId, l.qty - 1)} disabled={l.qty <= 1}><Icon name="minus" size={16} /></button>
                    </div>
                    <button className="icon-btn sm" aria-label={`حذف ${l.name}`} onClick={() => setQty(l.productId, l.variantId, 0)}><Icon name="trash" size={16} /></button>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>
      <div className="summary">
        <div><span>المجموع</span><strong>{formatPrice(subtotal)}</strong></div>
        <div className="muted"><span>التوصيل وكود الخصم</span><span>في الخطوة الجاية</span></div>
      </div>
      {suggest.length > 0 && <Suggestions title="يكمّل طلبك" list={suggest} />}
      <div className="action-bar">
        <button className="btn btn-brand grow press" disabled={over} onClick={() => nav('/checkout')}>كمّل الطلب · {formatPrice(subtotal)}</button>
      </div>
    </>
  );
}

export function Suggestions({ title, list }: { title: string; list: import('../lib/types').Product[] }) {
  return (
    <section className="suggest">
      <h2 className="h2">{title}</h2>
      <div className="hscroll">{list.map((p) => <ProductCard key={p.id} p={p} />)}</div>
    </section>
  );
}

/** تفاصيل طلب وتتبّعه: المراحل، السجل الزمني، الدفع، التوصيل، الفاتورة والتقييم بعد الاستلام */
export function OrderDetail() {
  const { id = '' } = useParams();
  const { user, authReady, settings, showToast, actor } = useStore();
  const [o, setO] = useState<Order | null | undefined>(undefined);
  const [bank, setBank] = useState<BankDetails | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  const wa = settings.contact.whatsapp || WHATSAPP;

  useEffect(() => {
    if (!user) return;
    return watchMyOrders(user.uid, (list) => setO(list.find((x) => x.id === id) ?? null), () => { void getOrder(id).then(setO).catch(() => setO(null)); });
  }, [user, id]);
  useEffect(() => { if (o?.payment === 'bank' && paymentStatusOf(o) !== 'paid') void getBank().then(setBank); }, [o?.payment, o?.paymentStatus]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (user && o?.status === 'delivered') void myReviews(user.uid).then(setReviews).catch(() => {}); }, [user, o?.status]);

  if (!authReady) return <div className="page"><div className="skel tall" /></div>;
  if (!user) return <Navigate to={`/login?next=/orders/${id}`} replace />;
  if (o === undefined) return <div className="page"><div className="skel tall" /></div>;
  if (!o) return <div className="page"><EmptyState mood="search" say="وين مشى؟" title="الطلب هذا مش موجود" text="تأكد من الرابط، أو افتح «طلباتي» وتلقى كل طلباتك." action={<Link to="/orders?tab=orders" className="btn btn-brand">افتح طلباتي</Link>} /></div>;

  const st = orderStage(o);
  const canCancelAsk = o.status !== 'delivered' && o.status !== 'cancelled';
  return (
    <div className="page fade order-detail">
      <div className="od-head">
        <div><h1 dir="ltr">#{o.number}</h1>{o.code && <small className="muted">كود الطلب: <strong dir="ltr">{o.code}</strong></small>}</div>
        <StatusPill o={o} />
      </div>
      <Progress o={o} />
      <StageCard o={o} />

      {o.payment === 'bank' && st !== 'cancelled' && paymentStatusOf(o) !== 'paid' && (
        <ProofBox o={o} bank={bank} onSent={(p) => setO({ ...o, ...p })} actorName={actor.name} />
      )}

      <section className="a-card pad">
        <h2 className="h3">السجل الزمني</h2>
        <Timeline o={o} />
      </section>

      <section className="a-card pad">
        <h2 className="h3">الدفع والتوصيل</h2>
        <div className="kv"><span>طريقة الدفع</span><span>{PAYMENT_LABEL[o.payment]}</span></div>
        <div className="kv"><span>حالة الدفع</span><PayPill o={o} /></div>
        {paymentStatusOf(o) === 'paid' && o.paidAt && <div className="kv"><span>تأكيد الدفع</span><span>{dt(o.paidAt)}</span></div>}
        {paymentStatusOf(o) === 'rejected' && o.paymentNote && <p className="alert sm">سبب الرفض: {o.paymentNote}</p>}
        <div className="kv"><span>المستلم</span><span>{o.delivery.name} · <span dir="ltr">{o.delivery.phone}</span>{o.phone2 ? <> · <span dir="ltr">{o.phone2}</span></> : null}</span></div>
        <div className="kv"><span>العنوان</span><span>{o.delivery.city} — {o.delivery.address}</span></div>
        {o.delivery.notes && <div className="kv"><span>ملاحظات</span><span>{o.delivery.notes}</span></div>}
      </section>

      <section className="a-card pad">
        <h2 className="h3">المنتجات</h2>
        <ul className="lines compact">
          {o.lines.map((l, i) => (
            <li key={i} className="line">
              <Link to={`/product/${l.productId}`}><Img src={l.image} alt="" /></Link>
              <div className="line-body">
                <strong>{l.name}</strong>
                <small>{l.variantName} · {l.qty} × {formatPrice(l.price)}</small>
                {canReview(o) && <ReviewBox o={o} index={i} existing={reviews.find((r) => r.id === reviewId(o.id, i))} onSaved={(r) => setReviews((x) => [...x.filter((y) => y.id !== r.id), r])} />}
              </div>
            </li>
          ))}
        </ul>
        <OrderMoney o={o} />
      </section>

      <div className="stack">
        {invoiceAvailable(o, false)
          ? <Link to={`/invoice/${o.id}`} className="btn btn-outline btn-block"><Icon name="print" size={18} /> الفاتورة</Link>
          : o.status !== 'cancelled' && <p className="muted sm center">الفاتورة تبان هنا أول ما تستلم طلبك.</p>}
        {wa && (
          <a className="btn btn-outline btn-block" target="_blank" rel="noreferrer" href={whatsappLink(wa, canCancelAsk
            ? `السلام عليكم طلوبي، عندي استفسار على طلبي رقم ${o.number}`
            : `السلام عليكم طلوبي، بخصوص طلبي رقم ${o.number}`)}><Icon name="whatsapp" size={18} /> عندك سؤال على الطلب؟ كلّمنا</a>
        )}
        {canCancelAsk && wa && (
          <a className="link-btn center" target="_blank" rel="noreferrer" onClick={() => showToast('تمام، فريقنا يراجع طلبك ويرد عليك قريب')}
            href={whatsappLink(wa, `السلام عليكم طلوبي، نبي نلغي طلبي رقم ${o.number} (الكود ${o.code ?? '-'}). السبب: `)}>تبي تلغي الطلب؟ اطلب الإلغاء عبر واتساب</a>
        )}
      </div>
    </div>
  );
}

/** إرفاق إثبات التحويل (الصورة إجبارية، رقم الحوالة اختياري) */
function ProofBox({ o, bank, onSent, actorName }: { o: Order; bank: BankDetails | null; onSent: (p: Partial<Order>) => void; actorName: string }) {
  const { showToast, user } = useStore();
  const ps = paymentStatusOf(o);
  const [open, setOpen] = useState(ps !== 'pending_review');
  const [ref, setRef] = useState(o.transferRef ?? '');
  const [proof, setProof] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  return (
    <section className="a-card pad proof-box" id="proof">
      <h2 className="h3"><Icon name="bank" size={20} /> {ps === 'pending_review' ? 'الحوالة قيد المراجعة' : ps === 'rejected' ? 'أعد إرسال إثبات التحويل' : 'أرفق إثبات التحويل'}</h2>
      {ps === 'pending_review' && !open ? (
        <>
          <p className="muted sm">بعتت صورة غلط؟ تقدر تبدّلها قبل ما نخلصو المراجعة.</p>
          <button className="btn btn-outline btn-sm" onClick={() => setOpen(true)}>تعديل الإثبات</button>
        </>
      ) : (
        <div className="stack sm-gap">
          <p className="muted sm">حوّل المبلغ للحساب هذا، وبعدها أرفق صورة الإيصال. الطلب يتحسب مدفوع لما نتأكد إن المبلغ وصلنا.</p>
          {bank && <BankCard bank={bank} amountText={o.total != null ? formatPrice(o.total) : `${formatPrice(o.subtotal - (o.discount ?? 0))} + التوصيل بعد تحديده`} />}
          <ProofInputs transferRef={ref} onRef={setRef} proof={proof} onProof={setProof} />
          {err && <p className="alert sm">{err}</p>}
          <button className="btn btn-brand btn-block" disabled={busy} onClick={async () => {
            if (!proof && !o.hasProof) { setErr('نحتاجو صورة الإيصال باش نراجع التحويل'); return; }
            setBusy(true); setErr(null);
            try {
              onSent(await submitPayment(o, ref, proof, { uid: user!.uid, name: actorName }));
              setOpen(false); setProof(null); showToast('وصلنا الإيصال! طلوبي يراجعه توا ✓');
            } catch (x) { setErr(authErrorMessage(x)); } finally { setBusy(false); }
          }}>{busy ? 'لحظة، نرسلو…' : 'إرسال الإثبات للمراجعة'}</button>
        </div>
      )}
    </section>
  );
}

/** تقييم منتج بعد استلامه */
function ReviewBox({ o, index, existing, onSaved }: { o: Order; index: number; existing?: Review; onSaved: (r: Review) => void }) {
  const { user, showToast } = useStore();
  const [open, setOpen] = useState(false);
  const [rating, setRating] = useState(existing?.rating ?? 5);
  const [text, setText] = useState(existing?.text ?? '');
  const [busy, setBusy] = useState(false);
  if (!open) {
    return existing
      ? <button className="link-btn sm review-done" onClick={() => setOpen(true)}><Stars value={existing.rating} size={14} /> تعديل تقييمك</button>
      : <button className="btn btn-outline btn-sm" onClick={() => setOpen(true)}><Icon name="star" size={16} /> قيّم المنتج</button>;
  }
  return (
    <div className="review-form">
      <Stars value={rating} onPick={setRating} size={24} label={`تقييم ${o.lines[index].name}`} />
      <textarea rows={2} aria-label="رأيك في المنتج" placeholder="كيف لقيته؟ رأيك يفيد غيرك (اختياري)" value={text} onChange={(e) => setText(e.target.value)} maxLength={1000} />
      <div className="row2">
        <button className="btn btn-outline btn-sm" onClick={() => setOpen(false)}>إلغاء</button>
        <button className="btn btn-brand btn-sm" disabled={busy} onClick={async () => {
          setBusy(true);
          try { onSaved(await saveReview(o, index, rating, text, user!)); setOpen(false); showToast('تسلم! تقييمك وصل 🤍'); }
          catch (x) { showToast(authErrorMessage(x)); } finally { setBusy(false); }
        }}>{busy ? '…' : 'حفظ التقييم'}</button>
      </div>
    </div>
  );
}

/** صفحة نجاح الطلب مع شخصية طلوبي */
export function OrderDone() {
  const { id = '' } = useParams();
  const { settings, user, actor } = useStore();
  const { state } = useLocation() as { state?: { order?: Order } };
  const [o, setO] = useState<Order | null>(state?.order ?? null);
  const [bank, setBank] = useState<BankDetails | null>(null);
  useEffect(() => { if (!o && user) void getOrder(id).then(setO).catch(() => {}); }, [o, user, id]);
  useEffect(() => { if (o?.payment === 'bank') void getBank().then(setBank); }, [o?.payment]);
  const wa = settings.contact.whatsapp || WHATSAPP;
  const bankWait = o?.payment === 'bank' && paymentStatusOf(o) !== 'paid';
  const msg = !o ? 'فريقنا بيتواصل معاك قريب باش يأكد الطلب.'
    : bankWait ? 'باقي خطوة صغيرة: حوّل المبلغ وأرفق صورة الإيصال، وطلوبي يأكد طلبك أول ما يتأكد من التحويل.'
      : o.deliveryFee === null ? 'بنتواصل معاك قريب نأكدو الطلب ونحددو سعر التوصيل لمدينتك.' : 'بنتواصل معاك قريب باش نأكدو الطلب، وتقدر تتابعه خطوة بخطوة من «طلباتي».';
  return (
    <div className="page fade done">
      <Talloubi mood="celebrate" size="lg" say={bankWait ? 'باقي خطوة صغيرة!' : 'يا سلام! 🎉'} alt="طلوبي يحتفل بطلبك" />
      <h1>وصلنا طلبك!</h1>
      {o && (
        <div className="done-ids">
          <div><small>رقم الطلب</small><strong dir="ltr">#{o.number}</strong></div>
          {o.code && <div><small>كود الطلب</small><strong dir="ltr">{o.code}</strong></div>}
        </div>
      )}
      <p className="muted">{msg}</p>
      {o?.payment === 'bank' && user && paymentStatusOf(o) !== 'paid' && <ProofBox o={o} bank={bank} onSent={(p) => setO({ ...o, ...p })} actorName={actor.name} />}
      {o && (
        <div className="a-card pad">
          <ul className="done-lines">{o.lines.map((l, i) => <li key={i}><span>{l.name} · {l.variantName} × {l.qty}</span><span>{formatPrice(l.price * l.qty)}</span></li>)}</ul>
          <OrderMoney o={o} />
          <p className="muted sm">{o.delivery.name} · {o.delivery.city} — {o.delivery.address}</p>
        </div>
      )}
      <div className="stack">
        <Link to={`/orders/${id}`} className="btn btn-brand btn-block">تتبّع الطلب</Link>
        {wa && <a className="btn btn-outline btn-block" target="_blank" rel="noreferrer"
          href={whatsappLink(wa, `السلام عليكم طلوبي، بخصوص طلبي رقم ${o?.number ?? id}`)}>كلّمنا على واتساب</a>}
      </div>
    </div>
  );
}

/** طلوبي يشرح للعميل وين وصل طلبه، بالشخصية المناسبة للمرحلة */
export function StageCard({ o }: { o: Order }) {
  const v = stageVoice(o);
  return (
    <section className={o.status === 'cancelled' ? 'mood-card' : 'mood-card soft'} aria-live="polite">
      <Talloubi mood={v.mood} size="sm" />
      <div><strong>{v.title}</strong><p>{v.text}</p></div>
    </section>
  );
}
