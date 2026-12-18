import { useEffect, useMemo, useRef, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Talloubi } from '../components/Talloubi';
import { EmptyState, ProductCard, Skeleton } from '../components/ProductCard';
import { queryProducts, type SortKey } from '../lib/logic';
import { useStore } from '../lib/store';

const SORTS: { k: SortKey; label: string }[] = [
  { k: 'new', label: 'الأحدث' },
  { k: 'priceAsc', label: 'السعر: من الأقل' },
  { k: 'priceDesc', label: 'السعر: من الأعلى' },
  { k: 'name', label: 'الاسم' },
];

export function Shop({ preorderOnly = false }: { preorderOnly?: boolean }) {
  const { categories, products, catalogReady, catalogError, reloadCatalog } = useStore();
  const [params, setParams] = useSearchParams();
  const [text, setText] = useState(params.get('q') ?? '');
  const [sort, setSort] = useState<SortKey>((params.get('sort') as SortKey) || 'new');
  const [inStock, setInStock] = useState(false);
  const [sheet, setSheet] = useState(false);
  const cat = preorderOnly ? 'preorder' : params.get('cat') ?? 'all';
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => { if (params.get('focus')) input.current?.focus(); }, [params]);

  const list = useMemo(() => queryProducts(products, { text, categoryId: cat, sort, inStockOnly: inStock }), [products, text, cat, sort, inStock]);
  const chips = [{ id: 'all', name: 'الكل' }, ...categories, { id: 'preorder', name: 'الحجز المسبق' }];
  const pick = (id: string) => { const p = new URLSearchParams(params); p.set('cat', id); p.delete('focus'); setParams(p, { replace: true }); };

  return (
    <div className="page fade">
      {preorderOnly && (
        <section className="pre-hero">
          <Talloubi mood="wait" size="sm" />
          <div>
            <h2>الحجز المسبق</h2>
            <p>منتجات في طريقها إلينا. احجزها الآن بالدفع عند الاستلام، وسنُعلمك بموعد توفّرها.</p>
          </div>
        </section>
      )}
      <form className="search" role="search" onSubmit={(e) => { e.preventDefault(); input.current?.blur(); }}>
        <Icon name="search" size={18} />
        <label htmlFor="q" className="sr-only">ابحث</label>
        <input id="q" ref={input} value={text} onChange={(e) => setText(e.target.value)} placeholder="ابحث باسم المنتج أو وصفه" enterKeyHint="search" />
        {text && <button type="button" className="icon-btn sm" aria-label="مسح البحث" onClick={() => setText('')}><Icon name="close" size={16} /></button>}
      </form>

      {!preorderOnly && (
        <div className="chips" role="tablist" aria-label="التصنيفات">
          {chips.map((c) => (
            <button key={c.id} role="tab" aria-selected={cat === c.id} className={cat === c.id ? 'chip on' : 'chip'} onClick={() => pick(c.id)}>{c.name}</button>
          ))}
        </div>
      )}

      <div className="toolbar">
        <span className="muted sm">{list.length ? `${list.length} منتج` : 'لا توجد نتائج'}</span>
        <button className="btn-ghost" onClick={() => setSheet(true)}><Icon name="sort" size={16} /> {SORTS.find((s) => s.k === sort)?.label}{inStock ? ' · المتوفر' : ''}</button>
      </div>

      {catalogError ? (
        <EmptyState mood="fix" title="تعذّر تحميل المنتجات" text={catalogError} action={<button className="btn btn-outline" onClick={() => void reloadCatalog()}>إعادة المحاولة</button>} />
      ) : !catalogReady ? <Skeleton /> : list.length ? (
        <div className="grid2">{list.map((p) => <ProductCard key={p.id} p={p} />)}</div>
      ) : (
        <EmptyState
          mood={text ? 'search' : 'prepare'}
          title={text ? `لا توجد نتائج لـ«${text.trim()}»` : cat === 'preorder' ? 'لا توجد منتجات للحجز المسبق حالياً' : 'لا توجد منتجات في هذا القسم حالياً'}
          text={text ? 'جرّب كلمة أقصر أو اسماً آخر، أو تصفّح جميع المنتجات.' : 'نعمل على إضافة منتجات جديدة إلى هذا القسم قريباً.'}
          action={<button className="btn btn-outline" onClick={() => { setText(''); if (!preorderOnly) pick('all'); }}>عرض جميع المنتجات</button>}
        />
      )}

      {sheet && (
        <div className="sheet-back" onClick={() => setSheet(false)}>
          <div className="sheet" role="dialog" aria-modal="true" aria-label="الترتيب والفلترة" onClick={(e) => e.stopPropagation()}>
            <div className="sheet-grip" />
            <h3>ترتيب حسب</h3>
            {SORTS.map((s) => (
              <button key={s.k} className={sort === s.k ? 'opt on' : 'opt'} onClick={() => setSort(s.k)}>
                {s.label} {sort === s.k && <Icon name="check" size={18} />}
              </button>
            ))}
            <h3>تصفية</h3>
            <label className="switch-row">
              <span>المنتجات المتوفرة فقط</span>
              <input type="checkbox" checked={inStock} onChange={(e) => setInStock(e.target.checked)} />
            </label>
            <button className="btn btn-brand btn-block" onClick={() => setSheet(false)}>عرض النتائج ({list.length})</button>
          </div>
        </div>
      )}
    </div>
  );
}
