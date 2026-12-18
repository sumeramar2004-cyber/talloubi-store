import { Link, Navigate } from 'react-router-dom';
import { EmptyState, ProductCard } from '../components/ProductCard';
import { useStore } from '../lib/store';

export function Favorites() {
  const { user, authReady, favorites, products } = useStore();
  if (!authReady) return <div className="page"><div className="skel tall" /></div>;
  if (!user) return <Navigate to="/login?next=/favorites" replace />;
  const list = favorites.map((id) => products.find((p) => p.id === id)).filter((p): p is NonNullable<typeof p> => !!p);
  return (
    <div className="page fade">
      {list.length ? <div className="grid2">{list.map((p) => <ProductCard key={p.id} p={p} />)}</div>
        : <EmptyState mood="love" title="قائمة المفضّلة فارغة" text="اضغط على ♥ في أي منتج لحفظه هنا والرجوع إليه لاحقاً." action={<Link to="/shop" className="btn btn-brand">تصفّح المنتجات</Link>} />}
    </div>
  );
}
