import { Link } from 'react-router-dom';
import type { Product } from '../lib/types';
import { formatPrice, isAvailable } from '../lib/logic';

export function ProductCard({ p, wide = false }: { p: Product; wide?: boolean }) {
  const available = isAvailable(p);
  const colors = p.variants.filter((v) => v.hex).slice(0, 5);
  return (
    <Link to={`/product/${p.id}`} className={wide ? 'pcard wide press' : 'pcard press'}>
      <span className="pcard-img">
        <img src={p.images[0] ?? './brand/mascot.webp'} alt="" loading="lazy" />
        {p.preorder && <span className="pill pill-brand">حجز مسبق</span>}
        {!p.preorder && !available && <span className="pill pill-dark">نفدت الكمية</span>}
      </span>
      <span className="pcard-body">
        <span className="pcard-name">{p.name}</span>
        <span className="pcard-price">{formatPrice(p.price)}</span>
        {colors.length > 1 && (
          <span className="dots" aria-label={`${p.variants.length} ألوان`}>
            {colors.map((v) => <span key={v.id} style={{ background: v.hex }} />)}
          </span>
        )}
      </span>
    </Link>
  );
}

export function EmptyState({ title, text, action }: { title: string; text: string; action?: React.ReactNode }) {
  return (
    <div className="empty">
      <img src="./brand/mascot.webp" alt="" className="empty-mascot bob" />
      <h2>{title}</h2>
      <p>{text}</p>
      {action}
    </div>
  );
}

export function Skeleton({ n = 4 }: { n?: number }) {
  return (
    <div className="grid2" aria-busy="true" aria-label="جارٍ التحميل">
      {Array.from({ length: n }, (_, i) => <div key={i} className="skel" />)}
    </div>
  );
}
