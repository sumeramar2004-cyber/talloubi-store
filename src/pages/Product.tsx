import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { EmptyState } from '../components/ProductCard';
import { formatPrice } from '../lib/logic';
import { useStore } from '../lib/store';

export function ProductPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { products, catalogReady, addToCart, showToast, cart, categories } = useStore();
  const p = products.find((x) => x.id === id);
  const firstAvail = p ? Math.max(0, p.variants.findIndex((v) => p.preorder || v.stock > 0)) : 0;
  const [vi, setVi] = useState(firstAvail);
  const [qty, setQty] = useState(1);
  const [img, setImg] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const variantImage = p?.variants[vi]?.image;

  // عند اختيار لون له صورة، ينتقل المعرض إليها
  useEffect(() => {
    const el = strip.current; if (!p || !variantImage || !el) return;
    const i = p.images.indexOf(variantImage);
    if (i >= 0) { el.scrollTo({ left: -i * el.clientWidth, behavior: 'smooth' }); setImg(i); }
  }, [p, variantImage]);

  if (!catalogReady) return <div className="page"><div className="skel tall" /></div>;
  if (!p) return <div className="page"><EmptyState title="المنتج غير موجود" text="ربما حُذف أو تغيّر رابطه." action={<button className="btn btn-brand" onClick={() => nav('/shop')}>تصفّح المنتجات</button>} /></div>;

  const v = p.variants[vi] ?? p.variants[0];
  const inCart = cart.find((l) => l.productId === p.id && l.variantId === v?.id)?.qty ?? 0;
  const max = p.preorder ? 99 : Math.max(0, (v?.stock ?? 0) - inCart);
  const soldOut = !p.preorder && (v?.stock ?? 0) <= 0;
  const cat = categories.find((c) => c.id === p.categoryId);
  const images = p.images.length ? p.images : ['./brand/mascot.webp'];

  const onScroll = () => {
    const el = strip.current; if (!el) return;
    setImg(Math.round(Math.abs(el.scrollLeft) / el.clientWidth));
  };
  const goImg = (i: number) => { const el = strip.current; if (el) el.scrollTo({ left: -i * el.clientWidth, behavior: 'smooth' }); setImg(i); };

  const add = () => {
    if (!v || max <= 0) return;
    const ok = addToCart({ productId: p.id, variantId: v.id, name: p.name, variantName: v.name, price: p.price, image: v.image || images[0], qty: Math.min(qty, max), preorder: p.preorder }, p.preorder ? 99 : v.stock);
    if (!ok) {
      // الزائر: نحفظ اختياره ونحوّله لتسجيل الدخول، ثم يُضاف المنتج لسلته تلقائياً
      showToast('سجّل دخولك أو أنشئ حساباً أولاً');
      nav(`/login?next=${encodeURIComponent(`/product/${p.id}`)}&reason=cart`);
      return;
    }
    showToast('أُضيف إلى السلة ✓');
    setQty(1);
  };

  return (
    <div className="page fade product">
      <div className="gallery">
        <div className="gallery-strip" ref={strip} onScroll={onScroll}>
          {images.map((src, i) => <img key={i} src={src} alt={`${p.name} — صورة ${i + 1}`} />)}
        </div>
        {images.length > 1 && (
          <div className="gallery-thumbs">
            {images.map((src, i) => (
              <button key={i} className={i === img ? 'thumb on' : 'thumb'} onClick={() => goImg(i)} aria-label={`عرض الصورة ${i + 1}`}><img src={src} alt="" /></button>
            ))}
          </div>
        )}
      </div>

      <div className="pd">
        {cat && <span className="muted sm">{cat.name}</span>}
        <h1>{p.name}</h1>
        <div className="pd-price">
          <strong>{formatPrice(p.price)}</strong>
          {p.preorder ? <span className="pill pill-brand">حجز مسبق{p.preorderEta ? ` · ${p.preorderEta}` : ''}</span>
            : soldOut ? <span className="pill pill-dark">نفد هذا اللون</span>
              : <span className="pill pill-ok">متوفر{(v?.stock ?? 0) <= 3 ? ` · آخر ${v?.stock} قطع` : ''}</span>}
        </div>

        {p.variants.length > 1 && (
          <>
            <h2 className="pd-h">اللون: <span className="brand">{v?.name}</span></h2>
            <div className="swatches">
              {p.variants.map((x, i) => (
                <button key={x.id} className={i === vi ? 'swatch on' : 'swatch'} onClick={() => { setVi(i); setQty(1); }}
                  aria-label={`${x.name}${!p.preorder && x.stock <= 0 ? ' (نفد)' : ''}`} aria-pressed={i === vi}>
                  {x.hex ? <span style={{ background: x.hex }} /> : <em>{x.name}</em>}
                  {!p.preorder && x.stock <= 0 && <i className="slash" />}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="tip">
          <img src="./brand/mascot.webp" alt="" />
          <p><strong>نصيحة طلوبي:</strong> {p.description}</p>
        </div>

        {p.compatibleWith && (<><h2 className="pd-h">متوافق مع</h2><p className="muted">{p.compatibleWith}</p></>)}
      </div>

      <div className="action-bar">
        <div className="qty" aria-label="الكمية">
          <button aria-label="زيادة" onClick={() => setQty((q) => Math.min(q + 1, Math.max(1, max)))} disabled={qty >= max}><Icon name="plus" size={18} /></button>
          <span aria-live="polite">{qty}</span>
          <button aria-label="إنقاص" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1}><Icon name="minus" size={18} /></button>
        </div>
        <button className="btn btn-brand grow press" onClick={add} disabled={max <= 0}>
          {soldOut ? 'نفدت الكمية' : max <= 0 ? 'كل الكمية في سلتك' : `${p.preorder ? 'احجز الآن' : 'أضف إلى السلة'} · ${formatPrice(p.price * qty)}`}
        </button>
      </div>
    </div>
  );
}
