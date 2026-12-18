import { useEffect, useRef, useState } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Talloubi } from '../components/Talloubi';
import { EmptyState, FavButton, ProductCard } from '../components/ProductCard';
import { Stars } from '../components/Stars';
import { productReviews } from '../lib/api-extra';
import type { Review } from '../lib/types';
import { addStockAlert, alertId, authErrorMessage, myStockAlerts, removeStockAlert } from '../lib/api';
import { Img } from '../components/Img';
import { formatPrice, ratingSummary, similarProducts } from '../lib/logic';
import { useStore } from '../lib/store';

export function ProductPage() {
  const { id } = useParams();
  const nav = useNavigate();
  const { products, catalogReady, addToCart, showToast, cart, categories, user } = useStore();
  const [alerts, setAlerts] = useState<Set<string>>(new Set());
  useEffect(() => {
    if (!user) { setAlerts(new Set()); return; }
    void myStockAlerts(user.uid).then((l) => setAlerts(new Set(l.map((a) => a.id)))).catch(() => undefined);
  }, [user]);
  const p = products.find((x) => x.id === id);
  const firstAvail = p ? Math.max(0, p.variants.findIndex((v) => p.preorder || v.stock > 0)) : 0;
  const [vi, setVi] = useState(firstAvail);
  const [qty, setQty] = useState(1);
  const [img, setImg] = useState(0);
  const strip = useRef<HTMLDivElement>(null);
  const variantImage = p?.variants[vi]?.image;
  const [zoom, setZoom] = useState<number | null>(null);
  const [reviews, setReviews] = useState<Review[]>([]);
  useEffect(() => {
    if (!id) return;
    let live = true;
    void productReviews(id).then((r) => { if (live) setReviews(r); }).catch(() => undefined);
    return () => { live = false; };
  }, [id]);
  // تغيّر المنتج (من المقترحات): نبدأ من أول صورة وأول لون متوفر
  useEffect(() => { setImg(0); setQty(1); setZoom(null); strip.current?.scrollTo({ left: 0 }); }, [id]);
  useEffect(() => { setVi(firstAvail); }, [id, firstAvail]);

  // عند اختيار لون له صورة، ينتقل المعرض إليها
  useEffect(() => {
    const el = strip.current; if (!p || !variantImage || !el) return;
    const i = p.images.indexOf(variantImage);
    if (i >= 0) { el.scrollTo({ left: -i * el.clientWidth, behavior: 'smooth' }); setImg(i); }
  }, [p, variantImage]);

  if (!catalogReady) return <div className="page"><div className="skel tall" /></div>;
  if (!p) return <div className="page"><EmptyState mood="search" say="وين مشى؟" title="المنتج هذا مش موجود" text="يمكن انشال أو تغيّر رابطه. عندنا غيره هلبا، شوفهم!" action={<button className="btn btn-brand" onClick={() => nav('/shop')}>شوف المنتجات</button>} /></div>;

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

  const share = async () => {
    const url = window.location.href;
    const text = `شوف «${p.name}» من طلوبي — ${formatPrice(p.price)}`;
    if (navigator.share) { try { await navigator.share({ title: p.name, text, url }); } catch { /* أُلغيت المشاركة */ } return; }
    try { await navigator.clipboard.writeText(url); showToast('نسخنا الرابط، شاركه مع صحابك ✓'); }
    catch { window.open(`https://wa.me/?text=${encodeURIComponent(`${text}\n${url}`)}`, '_blank', 'noopener'); }
  };
  const similar = similarProducts(p, products, 8);
  const rating = ratingSummary(reviews);

  const add = () => {
    if (!v || max <= 0) return;
    const ok = addToCart({ productId: p.id, variantId: v.id, name: p.name, variantName: v.name, price: p.price, image: v.image || images[0], qty: Math.min(qty, max), preorder: p.preorder }, p.preorder ? 99 : v.stock);
    if (!ok) {
      // الزائر: نحفظ اختياره ونحوّله لتسجيل الدخول، ثم يُضاف المنتج لسلته تلقائياً
      showToast('سجّل دخولك الأول، وطلوبي يحفظلك اختيارك');
      nav(`/login?next=${encodeURIComponent(`/product/${p.id}`)}&reason=cart`);
      return;
    }
    showToast('تمام! حطيناه في طلبك ✓');
    setQty(1);
  };

  const myAlert = user && v ? alertId(user.uid, p.id, v.id) : '';
  const watching = !!myAlert && alerts.has(myAlert);
  const notify = async () => {
    if (!v) return;
    if (!user) { showToast('سجّل دخولك باش نبلغك أول ما يتوفر'); nav(`/login?next=${encodeURIComponent(`/product/${p.id}`)}`); return; }
    try {
      if (watching) { await removeStockAlert(myAlert); setAlerts((s) => { const n = new Set(s); n.delete(myAlert); return n; }); showToast('تمام، لغينا التنبيه'); }
      else {
        await addStockAlert({ uid: user.uid, productId: p.id, variantId: v.id, productName: p.name, variantName: v.name, name: user.name ?? '', phone: user.phone ?? '', createdAt: Date.now() });
        setAlerts((s) => new Set(s).add(myAlert)); showToast('تمام! بنبلغك أول ما يتوفر ✓');
      }
    } catch (x) { showToast(authErrorMessage(x)); }
  };

  return (
    <div className="page fade product">
      <div className="gallery">
        <div className="gallery-strip" ref={strip} onScroll={onScroll}>
          {images.map((src, i) => (
            <button key={i} className="zoom-hit" onClick={() => setZoom(i)} aria-label={`تكبير الصورة ${i + 1}`}>
              <Img src={src} alt={`${p.name} — صورة ${i + 1}`} />
            </button>
          ))}
        </div>
        <div className="gallery-acts">
          <button className="icon-btn sm glass" onClick={() => setZoom(img)} aria-label="تكبير الصورة"><Icon name="zoom" size={18} /></button>
          <button className="icon-btn sm glass" onClick={() => void share()} aria-label="مشاركة المنتج"><Icon name="share" size={18} /></button>
        </div>
        {images.length > 1 && (
          <div className="gallery-thumbs">
            {images.map((src, i) => (
              <button key={i} className={i === img ? 'thumb on' : 'thumb'} onClick={() => goImg(i)} aria-label={`عرض الصورة ${i + 1}`}><Img src={src} alt="" loading="lazy" /></button>
            ))}
          </div>
        )}
      </div>

      <div className="pd">
        {cat && <span className="muted sm">{cat.name}</span>}
        <div className="pd-title"><h1>{p.name}</h1><FavButton id={p.id} name={p.name} className="fav-btn inline" /></div>
        {rating.count > 0 && <a href="#reviews" className="pd-rating" onClick={(e) => { e.preventDefault(); document.getElementById('reviews')?.scrollIntoView({ behavior: 'smooth' }); }}>
          <Stars value={rating.avg} label={`التقييم ${rating.avg.toFixed(1)} من 5`} /> <span className="muted sm">{rating.avg.toFixed(1)} · {rating.count} تقييم</span></a>}
        <div className="pd-price">
          <strong>{formatPrice(p.price)}</strong>
          {p.preorder ? <span className="pill pill-brand">حجز مسبق{p.preorderEta ? ` · ${p.preorderEta}` : ''}</span>
            : soldOut ? <span className="pill pill-dark">هذا الخيار خلص مؤقتاً</span>
              : <span className="pill pill-ok">متوفر{(v?.stock ?? 0) <= 3 ? ` · باقي ${v?.stock} بس` : ''}</span>}
        </div>

        {p.variants.length > 1 && (
          <>
            <h2 className="pd-h">{p.variants.some((x) => x.hex) ? 'اللون' : 'الخيار'}: <span className="brand">{v?.name}{v?.size ? ` · ${v.size}` : ''}</span></h2>
            <div className="swatches">
              {p.variants.map((x, i) => (
                <button key={x.id} className={i === vi ? 'swatch on' : 'swatch'} onClick={() => { setVi(i); setQty(1); }}
                  aria-label={`${x.name}${!p.preorder && x.stock <= 0 ? ' (نفد)' : ''}`} aria-pressed={i === vi}>
                  {x.hex ? <span style={{ background: x.hex }} /> : <em>{x.name}{x.size ? ` ${x.size}` : ''}</em>}
                  {!p.preorder && x.stock <= 0 && <i className="slash" />}
                </button>
              ))}
            </div>
          </>
        )}

        <div className="tip">
          <Talloubi mood="think" size="xs" />
          <p><strong>نصيحة طلوبي:</strong> {p.description}</p>
        </div>

        {p.compatibleWith && (<><h2 className="pd-h">متوافق مع</h2><p className="muted">{p.compatibleWith}</p></>)}

        {!!p.specs?.length && (<>
          <h2 className="pd-h">المواصفات</h2>
          <dl className="kv specs">{p.specs.map((x, i) => <div key={i}><dt>{x.k}</dt><dd>{x.v}</dd></div>)}</dl>
        </>)}

        <section id="reviews" className="reviews">
          <h2 className="pd-h">آراء المشترين {rating.count > 0 && <span className="muted sm">({rating.count})</span>}</h2>
          {reviews.length === 0 ? <p className="muted sm">ما فيش تقييمات بعد. أول ما حد يستلمه ويقيّمه، رأيه يبان هنا.</p> : (
            <ul className="review-list">
              {reviews.slice(0, 20).map((r) => (
                <li key={r.id}>
                  <div className="row-between"><strong>{r.name || 'عميل طلوبي'}</strong><Stars value={r.rating} /></div>
                  {r.text && <p>{r.text}</p>}
                  <small className="muted">{new Date(r.createdAt).toLocaleDateString('ar-LY', { dateStyle: 'medium' })} · مشتري موثّق</small>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>

      {similar.length > 0 && (
        <section className="suggest">
          <h2 className="pd-h">منتجات مشابهة</h2>
          <div className="hscroll">{similar.map((x) => <ProductCard key={x.id} p={x} />)}</div>
        </section>
      )}

      {zoom !== null && <Lightbox images={images} start={zoom} name={p.name} onClose={() => setZoom(null)} />}

      <div className="action-bar">
        {!soldOut && <div className="qty" aria-label="الكمية">
          <button aria-label="زيادة" onClick={() => setQty((q) => Math.min(q + 1, Math.max(1, max)))} disabled={qty >= max}><Icon name="plus" size={18} /></button>
          <span aria-live="polite">{qty}</span>
          <button aria-label="إنقاص" onClick={() => setQty((q) => Math.max(1, q - 1))} disabled={qty <= 1}><Icon name="minus" size={18} /></button>
        </div>}
        {soldOut ? (
          <button className={watching ? 'btn btn-outline grow press' : 'btn btn-brand grow press'} aria-pressed={watching} title={watching ? 'اضغط لإلغاء التنبيه' : undefined} onClick={() => void notify()}>
            <Icon name="bell" size={18} /> {watching ? 'بنبلغك أول ما يتوفر ✓ (إلغاء)' : 'نبّهني لما يتوفر'}
          </button>
        ) : <button className="btn btn-brand grow press" onClick={add} disabled={max <= 0}>
          {max <= 0 ? 'كل الكمية المتوفرة صارت في طلبك' : `${p.preorder ? 'احجزه توا' : 'أضف لطلبي'} · ${formatPrice(p.price * qty)}`}
        </button>}
      </div>
    </div>
  );
}

/** عارض الصور المكبّرة: سحب للتنقل، أزرار، ولوحة المفاتيح */
function Lightbox({ images, start, name, onClose }: { images: string[]; start: number; name: string; onClose: () => void }) {
  const [i, setI] = useState(start);
  const [big, setBig] = useState(false);
  const touch = useRef<number | null>(null);
  const n = images.length;
  const go = (d: number) => { setBig(false); setI((x) => (x + d + n) % n); };
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') go(1); // RTL: اليسار = التالي
      else if (e.key === 'ArrowRight') go(-1);
    };
    window.addEventListener('keydown', k);
    const prev = document.body.style.overflow; document.body.style.overflow = 'hidden';
    return () => { window.removeEventListener('keydown', k); document.body.style.overflow = prev; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="lightbox" role="dialog" aria-modal="true" aria-label={`صور ${name}`}
      onTouchStart={(e) => { touch.current = e.touches[0].clientX; }}
      onTouchEnd={(e) => { if (touch.current == null || big) return; const dx = e.changedTouches[0].clientX - touch.current; touch.current = null; if (Math.abs(dx) > 50) go(dx > 0 ? 1 : -1); }}>
      <button className="lb-close" onClick={onClose} aria-label="إغلاق"><Icon name="close" /></button>
      <div className={big ? 'lb-stage big' : 'lb-stage'} onClick={() => setBig((b) => !b)}>
        <Img src={images[i]} alt={`${name} — صورة ${i + 1}`} />
      </div>
      {n > 1 && <>
        <button className="lb-nav prev" onClick={() => go(-1)} aria-label="الصورة السابقة"><Icon name="back" /></button>
        <button className="lb-nav next" onClick={() => go(1)} aria-label="الصورة التالية"><Icon name="arrow" /></button>
        <p className="lb-count" aria-live="polite">{i + 1} / {n}</p>
      </>}
    </div>
  );
}
