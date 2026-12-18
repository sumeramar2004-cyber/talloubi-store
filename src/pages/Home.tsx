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
  if (h < 5) return 'سهرانين؟ ✦ طلوبي معاك';
  if (h < 12) return 'صباح الترتيب ✦ أهلاً بيك';
  if (h < 17) return 'نهارك مرتب ✦ أهلاً بيك';
  return 'مساء الترتيب ✦ أهلاً بيك';
}

/** زر الإعلان: منتج مرتبط، أو رابط داخلي، أو رابط خارجي https */
function AdAction({ ad }: { ad: HomeAd }) {
  const text = ad.buttonText || 'شوف التفاصيل';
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
  { n: '1', t: 'اختار اللي يعجبك', d: 'حدد اللون والكمية، وحطه في طلبك.' },
  { n: '2', t: 'أكّد بياناتك', d: 'اسمك ورقمك وعنوانك، وبس.' },
  { n: '3', t: 'استلم طلبك', d: 'طلوبي يوصله لعندك، وسعر التوصيل يبان قبل ما تأكد.' },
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
          <p className="muted">{settings.home.subtitle.trim() || 'متجر شبابي لمستلزمات الدراسة والتنظيم والإكسسوارات التقنية.'}</p>
          <Link to="/shop" className="btn btn-brand press">يلا نتسوّق <Icon name="arrow" size={18} /></Link>
        </div>
        <img src="./brand/desk.webp" alt="طلوبي على مكتبه المرتب" className="hero-img" />
      </section>

      <div className="sec-head">
        <h2>شن نرتب اليوم؟</h2>
        <Link to="/categories">الكل</Link>
      </div>
      <div className="cat-grid">
        {categories.map((c) => <CategoryTile key={c.id} c={c} />)}
        <CategoryTile c={{ id: 'preorder', name: 'الحجز المسبق', note: 'احجز قبل الوصول', image: './brand/cat_preorder.webp', order: 99, tone: 'cream' }} />
      </div>

      {ads.length > 0 ? <NewArrivals ads={ads} /> : (
        <section className="promo">
          <span className="pill pill-glass">{hasPre ? 'الحجز المسبق' : 'جديد'}</span>
          <h3>{hasPre ? 'احجز منتجك القادم قبل وصوله' : newest ? `وصل حديثاً: ${newest.name}` : 'منتجات جديدة في الطريق'}</h3>
          <p>{hasPre ? 'ثبّت طلبك توا، وطلوبي يبلغك أول ما يوصل.' : 'طلوبي يجيبلك الجديد أول بأول.'}</p>
          <Link to={hasPre ? '/preorders' : newest ? `/product/${newest.id}` : '/shop'} className="btn btn-white btn-sm">شوف التفاصيل</Link>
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
        <h2>طلبك يوصلك مرتّب</h2>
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
