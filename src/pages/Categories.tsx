import { Link } from 'react-router-dom';
import type { Category } from '../lib/types';
import { useStore } from '../lib/store';

export function CategoryTile({ c }: { c: Category }) {
  const to = c.id === 'preorder' ? '/preorders' : `/shop?cat=${c.id}`;
  return (
    <Link to={to} className={`cat-tile tone-${c.tone} press${c.id === 'preorder' ? ' cat-only-img' : ''}`} aria-label={c.name}>
      {c.id !== 'preorder' && <span className="cat-name">{c.name}</span>}
      {c.image ? <img src={c.image} alt="" loading="lazy" /> : <span className="cat-note">{c.note}</span>}
    </Link>
  );
}

export function Categories() {
  const { categories, products } = useStore();
  return (
    <div className="page fade">
      <p className="muted pad">اختر القسم اللي تحتاجه، وطلوبي يرتب لك الباقي.</p>
      <div className="cat-list">
        {categories.map((c) => {
          const n = products.filter((p) => p.categoryId === c.id).length;
          return (
            <Link key={c.id} to={`/shop?cat=${c.id}`} className={`cat-row tone-${c.tone} press`}>
              <span><strong>{c.name}</strong><small>{n ? `${n} منتج` : 'قريباً'}</small></span>
              {c.image ? <img src={c.image} alt="" /> : <img src="./brand/mascot.webp" alt="" className="cat-row-m" />}
            </Link>
          );
        })}
        <Link to="/preorders" className="cat-row tone-cream press">
          <span><strong>الحجز المسبق</strong><small>احجز قبل الوصول</small></span>
          <img src="./brand/cat_preorder.webp" alt="" />
        </Link>
      </div>
    </div>
  );
}
