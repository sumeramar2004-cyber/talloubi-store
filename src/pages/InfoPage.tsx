import { Navigate, useParams } from 'react-router-dom';
import { EmptyState } from '../components/ProductCard';
import { useStore } from '../lib/store';
import type { StoreSettings } from '../lib/types';

export const PAGE_TITLES: Record<keyof StoreSettings['pages'], string> = {
  privacy: 'سياسة الخصوصية', terms: 'الشروط والأحكام', returns: 'الإلغاء والاستبدال والاسترجاع', faq: 'الأسئلة الشائعة',
};

/** صفحات نصية يكتب محتواها المدير من لوحة الإدارة (لا محتوى افتراضي مخترع) */
export function InfoPage() {
  const { key } = useParams();
  const { settings } = useStore();
  if (!key || !(key in PAGE_TITLES)) return <Navigate to="/home" replace />;
  const k = key as keyof StoreSettings['pages'];
  const text = settings.pages[k].trim();
  return (
    <div className="page fade info-page">
      <h1>{PAGE_TITLES[k]}</h1>
      {text ? <div className="pre">{text}</div> : <EmptyState mood="think" title="هذه الصفحة قيد الإعداد" text="سيُنشر محتواها قريباً. لأي استفسار، تواصل معنا عبر واتساب." />}
    </div>
  );
}
