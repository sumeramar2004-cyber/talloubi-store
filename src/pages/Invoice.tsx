import { useEffect, useState } from 'react';
import { Link, Navigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { EmptyState } from '../components/ProductCard';
import { authErrorMessage, getOrder } from '../lib/api';
import { formatPrice, PAYMENT_LABEL, PAYMENT_STATUS_LABEL, paymentStatusOf, STATUS_LABEL, invoiceAvailable, can } from '../lib/logic';
import { useStore } from '../lib/store';
import type { Order } from '../lib/types';

/** فاتورة / ورقة توصيل قابلة للطباعة — لصاحب الطلب والإدارة */
export function Invoice() {
  const { id } = useParams();
  const { user, authReady } = useStore();
  const [o, setO] = useState<Order | null | undefined>(undefined);
  const [err, setErr] = useState<string | null>(null);
  useEffect(() => {
    if (!user || !id) return;
    getOrder(id).then(setO).catch((e) => { setErr(authErrorMessage(e)); setO(null); });
  }, [user, id]);

  if (!authReady) return <div className="invoice-page"><div className="skel tall" /></div>;
  if (!user) return <Navigate to={`/login?next=/invoice/${id}`} replace />;
  const isStaff = can(user, 'orders') || can(user, 'payments');
  const back = isStaff ? '/admin' : `/orders/${id}`;
  if (o === undefined) return <div className="invoice-page"><div className="skel tall" /></div>;
  if (!o) return <div className="invoice-page"><EmptyState mood="search" title="ما لقيناش الطلب هذا" text={err ?? 'تأكد من الرابط، أو ارجع لطلباتك.'} action={<Link to={back} className="btn btn-outline btn-sm">رجوع</Link>} /></div>;

  if (!invoiceAvailable(o, isStaff)) return (
    <div className="invoice-page"><EmptyState mood="wait" title="الفاتورة تبان بعد الاستلام" text="أول ما يوصلك طلبك تقدر تطبع فاتورتك أو تحفظها PDF. طلوبي يجهّزها من توا." action={<Link to={back} className="btn btn-outline btn-sm">رجوع للطلب</Link>} /></div>
  );
  const ps = paymentStatusOf(o);
  return (
    <div className="invoice-page">
      <div className="inv-tools no-print">
        <Link to={back} className="btn btn-outline btn-sm"><Icon name="back" size={16} /> رجوع</Link>
        <button className="btn btn-brand btn-sm" onClick={() => window.print()}><Icon name="print" size={16} /> طباعة / حفظ PDF</button>
      </div>
      <article className="invoice">
        <header className="inv-head">
          <img src="./brand/logo.webp" alt="طلوبي" />
          <div>
            <h1>فاتورة طلب</h1>
            <p dir="ltr">#{o.number}{o.code ? ` · ${o.code}` : ''}</p>
            <p>{new Date(o.createdAt).toLocaleString('ar-LY', { dateStyle: 'medium', timeStyle: 'short' })}</p>
          </div>
        </header>
        <section className="inv-grid">
          <div>
            <h2>التوصيل إلى</h2>
            <p><strong>{o.delivery.name}</strong></p>
            <p dir="ltr" className="ltr-right">{o.delivery.phone}{o.phone2 ? ` · ${o.phone2}` : ''}</p>
            <p>{o.delivery.city} — {o.delivery.address}</p>
            {o.delivery.notes && <p>ملاحظات: {o.delivery.notes}</p>}
          </div>
          <div>
            <h2>الطلب</h2>
            <p>الحالة: {STATUS_LABEL[o.status]}</p>
            <p>الدفع: {PAYMENT_LABEL[o.payment] ?? o.payment} · {PAYMENT_STATUS_LABEL[ps]}</p>
            {o.transferRef && <p>رقم الحوالة: <span dir="ltr">{o.transferRef}</span></p>}
            {o.paidAt && <p>تأكيد الدفع: {new Date(o.paidAt).toLocaleString('ar-LY', { dateStyle: 'medium', timeStyle: 'short' })}</p>}
          </div>
        </section>
        <table className="inv-table">
          <thead><tr><th>المنتج</th><th>الكمية</th><th>السعر</th><th>المجموع</th></tr></thead>
          <tbody>
            {o.lines.map((l) => (
              <tr key={l.productId + l.variantId}>
                <td>{l.name}<small>{l.variantName}{l.preorder ? ' · حجز مسبق' : ''}</small></td>
                <td>{l.qty}</td><td>{formatPrice(l.price)}</td><td>{formatPrice(l.price * l.qty)}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div className="inv-totals">
          <div><span>المنتجات</span><span>{formatPrice(o.subtotal)}</span></div>
          {!!o.discount && <div><span>الخصم{o.couponCode ? ` (${o.couponCode})` : ''}</span><span>− {formatPrice(o.discount)}</span></div>}
          <div><span>التوصيل</span><span>{o.deliveryFee == null ? 'يُحدَّد' : formatPrice(o.deliveryFee)}</span></div>
          <div className="total"><span>الإجمالي</span><strong>{o.total != null ? formatPrice(o.total) : `${formatPrice(o.subtotal - (o.discount ?? 0))} + التوصيل`}</strong></div>
          {o.payment === 'cod' && ps !== 'paid' && o.total != null && <div className="cod"><span>المطلوب تحصيله عند الاستلام</span><strong>{formatPrice(o.total)}</strong></div>}
        </div>
        <footer className="inv-foot">شكراً إنك اخترت طلوبي 🤍 · نرتب تفاصيلك، لتتفرغ لطموحك.</footer>
      </article>
    </div>
  );
}
