import { Link, useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { EmptyState } from '../components/ProductCard';
import { formatPrice } from '../lib/logic';
import { useStore } from '../lib/store';

export function Cart() {
  const { cart, subtotal, setQty, products } = useStore();
  const nav = useNavigate();

  if (!cart.length) {
    return <div className="page"><EmptyState title="سلتك فاضية" text="خلّنا نرتب لك شي حلو." action={<Link to="/shop" className="btn btn-brand">تصفّح المنتجات</Link>} /></div>;
  }

  return (
    <div className="page fade">
      <ul className="lines">
        {cart.map((l) => {
          const stock = l.preorder ? 99 : products.find((p) => p.id === l.productId)?.variants.find((v) => v.id === l.variantId)?.stock ?? l.qty;
          return (
            <li key={`${l.productId}-${l.variantId}`} className="line">
              <Link to={`/product/${l.productId}`}><img src={l.image} alt="" /></Link>
              <div className="line-body">
                <strong>{l.name}</strong>
                <small>{l.variantName}{l.preorder ? ' · حجز مسبق' : ''}</small>
                {!l.preorder && l.qty > stock && <small className="err">المتوفر {stock} فقط</small>}
                <div className="line-foot">
                  <span className="price">{formatPrice(l.price * l.qty)}</span>
                  <div className="qty sm">
                    <button aria-label="زيادة" onClick={() => setQty(l.productId, l.variantId, l.qty + 1)} disabled={l.qty >= stock}><Icon name="plus" size={16} /></button>
                    <span>{l.qty}</span>
                    <button aria-label={l.qty === 1 ? 'حذف' : 'إنقاص'} onClick={() => setQty(l.productId, l.variantId, l.qty - 1)}><Icon name={l.qty === 1 ? 'trash' : 'minus'} size={16} /></button>
                  </div>
                </div>
              </div>
            </li>
          );
        })}
      </ul>

      <div className="summary">
        <div><span>المجموع الفرعي</span><strong>{formatPrice(subtotal)}</strong></div>
        <div className="muted"><span>التوصيل</span><span>يُحدَّد ويُؤكَّد معك</span></div>
        <div className="muted"><span>طريقة الدفع</span><span>الدفع عند الاستلام</span></div>
      </div>

      <div className="action-bar">
        <button className="btn btn-brand grow press" onClick={() => nav('/checkout')}>إتمام الطلب · {formatPrice(subtotal)}</button>
      </div>
    </div>
  );
}
