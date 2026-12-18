import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { ProductCard, Skeleton } from '../components/ProductCard';
import { useStore } from '../lib/store';
import { CategoryTile } from './Categories';

const STEPS = [
  { n: '1', t: 'اختر منتجاتك', d: 'حدّد اللون والكمية وأضفها للسلة.' },
  { n: '2', t: 'أكّد بياناتك', d: 'الاسم والهاتف والعنوان، بدون تعقيد.' },
  { n: '3', t: 'استلم وادفع', d: 'الدفع عند الاستلام، ونأكد معك سعر التوصيل.' },
];

export function Home() {
  const { categories, products, catalogReady } = useStore();
  const featured = products.filter((p) => p.featured);
  const picks = (featured.length ? featured : products).slice(0, 6);
  const newest = [...products].sort((a, b) => b.createdAt - a.createdAt)[0];
  const hasPre = products.some((p) => p.preorder);

  return (
    <div className="page fade">
      <section className="hero">
        <div className="hero-text">
          <p className="eyebrow">صباح الترتيب ✦ أهلاً بك</p>
          <h1>نرتب تفاصيلك،<br /><span>لتتفرغ لطموحك.</span></h1>
          <p className="muted">متجر شبابي لمستلزمات الدراسة والتنظيم والإكسسوارات التقنية.</p>
          <Link to="/shop" className="btn btn-brand press">تسوّق الآن <Icon name="arrow" size={18} /></Link>
        </div>
        <img src="./brand/desk.webp" alt="طلوبي على مكتبه المرتب" className="hero-img" />
      </section>

      <div className="sec-head">
        <h2>ماذا نرتب اليوم؟</h2>
        <Link to="/categories">الكل</Link>
      </div>
      <div className="cat-grid">
        {categories.map((c) => <CategoryTile key={c.id} c={c} />)}
        <CategoryTile c={{ id: 'preorder', name: 'الحجز المسبق', note: 'احجز قبل الوصول', image: './brand/cat_preorder.webp', order: 99, tone: 'cream' }} />
      </div>

      <section className="promo">
        <span className="pill pill-glass">{hasPre ? 'الحجز المسبق' : 'جديد'}</span>
        <h3>{hasPre ? 'احجز منتجك القادم قبل وصوله' : newest ? `وصل حديثاً: ${newest.name}` : 'منتجات جديدة في الطريق'}</h3>
        <p>{hasPre ? 'ثبّت طلبك الآن، ونبلغك أول ما يوصل.' : 'تابع جديد طلوبي أولاً بأول.'}</p>
        <Link to={hasPre ? '/preorders' : newest ? `/product/${newest.id}` : '/shop'} className="btn btn-white btn-sm">اعرف أكثر</Link>
        <img src="./brand/mascot.webp" alt="" className="promo-mascot" />
      </section>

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
        <h2>طلبك يوصلك مرتباً</h2>
        <ol>
          {STEPS.map((s) => (
            <li key={s.n}><span className="how-n">{s.n}</span><span><strong>{s.t}</strong><small>{s.d}</small></span></li>
          ))}
        </ol>
        <div className="how-badges">
          <span><Icon name="cash" size={18} /> الدفع عند الاستلام</span>
          <span><Icon name="truck" size={18} /> توصيل لكل المدن</span>
        </div>
      </section>

      <footer className="foot">
        <img src="./brand/logo.webp" alt="طلوبي" />
        <p dir="ltr">Dream it · Plan it · Do it</p>
      </footer>
    </div>
  );
}
