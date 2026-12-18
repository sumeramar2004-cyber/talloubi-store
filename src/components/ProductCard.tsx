import { Link, useNavigate } from 'react-router-dom';
import type { Product } from '../lib/types';
import { formatPrice, isAvailable } from '../lib/logic';
import { useStore } from '../lib/store';
import { Icon } from './Icon';
import { Img } from './Img';
import { Talloubi, type Mood } from './Talloubi';

/** زر المفضّلة — الزائر يُحوَّل لتسجيل الدخول */
export function FavButton({ id, name, className = 'fav-btn' }: { id: string; name: string; className?: string }) {
  const { favorites, toggleFavorite, showToast } = useStore();
  const nav = useNavigate();
  const on = favorites.includes(id);
  return (
    <button type="button" className={on ? `${className} on` : className} aria-pressed={on}
      aria-label={on ? `إزالة ${name} من المفضّلة` : `إضافة ${name} للمفضّلة`}
      onClick={(e) => {
        e.preventDefault(); e.stopPropagation();
        if (!toggleFavorite(id)) { showToast('سجّل الدخول لحفظ المنتجات في المفضّلة'); nav(`/login?next=${encodeURIComponent(`/product/${id}`)}`); return; }
        showToast(on ? 'تمت الإزالة من المفضّلة' : 'تمت الإضافة إلى المفضّلة');
      }}>
      <Icon name="heart" size={18} />
    </button>
  );
}

export function ProductCard({ p, wide = false }: { p: Product; wide?: boolean }) {
  const available = isAvailable(p);
  const colors = p.variants.filter((v) => v.hex).slice(0, 5);
  return (
    <div className="pcard-wrap">
    <FavButton id={p.id} name={p.name} />
    <Link to={`/product/${p.id}`} className={wide ? 'pcard wide press' : 'pcard press'}>
      <span className="pcard-img">
        <Img src={p.images[0] ?? './brand/mascot.webp'} alt="" loading="lazy" />
        {p.preorder && <span className="pill pill-brand">حجز مسبق</span>}
        {!p.preorder && !available && <span className="pill pill-dark">غير متوفر</span>}
      </span>
      <span className="pcard-body">
        <span className="pcard-name">{p.name}</span>
        <span className="pcard-price">{formatPrice(p.price)}</span>
        {colors.length > 1 && (
          <span className="dots" aria-label={`${p.variants.length} خيارات ألوان`}>
            {colors.map((v) => <span key={v.id} style={{ background: v.hex }} />)}
          </span>
        )}
      </span>
    </Link>
    </div>
  );
}

export function EmptyState({ title, text, action, mood = 'wave', say }: { title: string; text: string; action?: React.ReactNode; mood?: Mood; say?: string }) {
  return (
    <div className="empty">
      <Talloubi mood={mood} say={say} />
      <h2>{title}</h2>
      <p>{text}</p>
      {action}
    </div>
  );
}

export function Skeleton({ n = 4 }: { n?: number }) {
  return (
    <div className="grid2" aria-busy="true" aria-label="جارٍ تحميل المنتجات">
      {Array.from({ length: n }, (_, i) => <div key={i} className="skel" />)}
    </div>
  );
}
