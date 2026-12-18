import { useEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { ProductCard, Skeleton } from '../components/ProductCard';
import { listAds } from '../lib/api';
import { visibleAds } from '../lib/logic';
import { useStore } from '../lib/store';
import type { HomeAd } from '../lib/types';
import { CategoryTile } from './Categories';
import { Talloubi } from '../components/Talloubi';

/** تحية حسب وقت اليوم */
function greeting(h = new Date().getHours()): string {
  if (h >= 5 && h < 12) return 'صباح الخير ✦ أهلاً بك';
  return 'مساء الخير ✦ أهلاً بك';
}

/** زر الإعلان: منتج مرتبط، أو رابط داخلي، أو رابط خارجي https */
function AdAction({ ad }: { ad: HomeAd }) {
  const text = ad.buttonText || 'عرض التفاصيل';
  if (ad.productId) return <Link to={`/product/${ad.productId}`} className="btn btn-white btn-sm">{text}</Link>;
  if (ad.link.startsWith('/')) return <Link to={ad.link} className="btn btn-white btn-sm">{text}</Link>;
  if (/^https:\/\//i.test(ad.link)) return <a href={ad.link} target="_blank" rel="noreferrer" className="btn btn-white btn-sm">{text}</a>;
  return null;
}

/** قسم «وصل حديثاً»: إعلانات تُدار من لوحة الإدارة */
function NewArrivals({ ads }: { ads: HomeAd[] }) {
  const strip = useRef<HTMLDivElement>(null);
  const [i, setI] = useState(0);
  return (
    <section className="ads" aria-label="وصل حديثاً">
      <div className="ads-strip" ref={strip} onScroll={() => { const el = strip.current; if (el) setI(Math.round(Math.abs(el.scrollLeft) / el.clientWidth)); }}>
        {ads.map((ad) => (
          <article key={ad.id} className={ad.image ? 'ad' : 'ad no-img'}>
            <div className="ad-text">
              <span className="pill pill-glass">وصل حديثاً</span>
              <h3>{ad.title}</h3>
              {ad.description && <p>{ad.description}</p>}
              <AdAction ad={ad} />
            </div>
            {ad.image ? <img src={ad.image} alt="" className="ad-img" /> : <img src="./brand/mascot.webp" alt="" className="promo-mascot" />}
          </article>
        ))}
      </div>
      {ads.length > 1 && (
        <div className="ads-dots">
          {ads.map((a, k) => <button key={a.id} className={k === i ? 'on' : ''} aria-label={`الإعلان ${k + 1}`}
            onClick={() => { const el = strip.current; if (el) el.scrollTo({ left: -k * el.clientWidth, behavior: 'smooth' }); setI(k); }} />)}
        </div>
      )}
    </section>
  );
}

const STEPS = [
  { n: '1', t: 'اختر منتجاتك', d: 'حدّد اللون والكمية، ثم أضف المنتج إلى طلبك.' },
  { n: '2', t: 'أدخل بيانات التوصيل', d: 'الاسم ورقم الهاتف والعنوان وطريقة الدفع.' },
  { n: '3', t: 'استلم طلبك', d: 'يظهر سعر التوصيل حسب مدينتك قبل تأكيد الطلب.' },
];

export function Home() {
  const { categories, products, catalogReady, settings } = useStore();
  const featured = products.filter((p) => p.featured);
  const picks = (featured.length ? featured : products).slice(0, 6);
  const newest = [...products].sort((a, b) => b.createdAt - a.createdAt)[0];
  const hasPre = products.some((p) => p.preorder);
  const [ads, setAds] = useState<HomeAd[]>([]);
  useEffect(() => { listAds(true).then((a) => setAds(visibleAds(a))).catch(() => setAds([])); }, []);

  return (
    <div className="page fade">
      <section className="hero">
        <div className="hero-text">
          <p className="eyebrow">{greeting()}</p>
          {settings.home.title.trim() ? <h1>{settings.home.title}</h1> : <h1>نرتب تفاصيلك،<br /><span>لتتفرغ لطموحك.</span></h1>}
          <p className="muted">{settings.home.subtitle.trim() || 'متجر متخصص في مستلزمات الدراسة والتنظيم والإكسسوارات التقنية.'}</p>
          <Link to="/shop" className="btn btn-brand press">تصفّح المنتجات <Icon name="arrow" size={18} /></Link>
        </div>
        <img src="./brand/desk.webp" alt="شخصية طلوبي على مكتب مرتّب" className="hero-img" />
      </section>

      <div className="sec-head">
        <h2>تسوّق حسب القسم</h2>
        <Link to="/categories">الكل</Link>
      </div>
      <div className="cat-grid">
        {categories.map((c) => <CategoryTile key={c.id} c={c} />)}
        <CategoryTile c={{ id: 'preorder', name: 'الحجز المسبق', note: 'احجز قبل الوصول', image: './brand/cat_preorder.webp', order: 99, tone: 'cream' }} />
      </div>

      {ads.length > 0 ? <NewArrivals ads={ads} /> : (
        <section className="promo">
          <span className="pill pill-glass">{hasPre ? 'الحجز المسبق' : 'جديد'}</span>
          <h3>{hasPre ? 'احجز منتجك قبل وصوله' : newest ? `وصل حديثاً: ${newest.name}` : 'منتجات جديدة قريباً'}</h3>
          <p>{hasPre ? 'ثبّت حجزك الآن، وسنُعلمك فور توفّر المنتج.' : 'تابع أحدث المنتجات المضافة إلى المتجر.'}</p>
          <Link to={hasPre ? '/preorders' : newest ? `/product/${newest.id}` : '/shop'} className="btn btn-white btn-sm">عرض التفاصيل</Link>
          <Talloubi mood={hasPre ? 'wait' : 'shop'} />
        </section>
      )}

      <div className="sec-head">
        <h2>اختيارات طلوبي</h2>
        <Link to="/shop">كل المنتجات</Link>
      </div>
      {!catalogReady ? <Skeleton n={2} /> : (
        <div className="grid2">
          {picks.map((p) => <ProductCard key={p.id} p={p} />)}
        </div>
      )}

      <section className="how">
        <h2>كيف تطلب من طلوبي</h2>
        <ol>
          {STEPS.map((s) => (
            <li key={s.n}><span className="how-n">{s.n}</span><span><strong>{s.t}</strong><small>{s.d}</small></span></li>
          ))}
        </ol>
        <div className="how-badges">
          {settings.payments.cod && <span><Icon name="cash" size={18} /> الدفع عند الاستلام</span>}
          {settings.payments.bank && <span><Icon name="bank" size={18} /> تحويل مصرفي</span>}
          <span><Icon name="truck" size={18} /> توصيل حسب مدينتك</span>
        </div>
      </section>

    </div>
  );
}
