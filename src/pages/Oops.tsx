import { Component, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '../components/ProductCard';

/** رابط غير موجود: رسالة واضحة مع رابط للعودة إلى المتجر */
export function NotFound() {
  return (
    <div className="page fade err-page">
      <EmptyState mood="search" title="الصفحة غير موجودة"
        text="قد يكون الرابط غير صحيح أو أن الصفحة نُقلت."
        action={<Link to="/home" className="btn btn-brand">العودة إلى الرئيسية</Link>} />
    </div>
  );
}

/** خطأ غير متوقع في العرض: بدل الشاشة البيضاء، طلوبي يشرح بلطف ويعطي حلاً */
export class ErrorBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.error(e); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="page err-page">
        <EmptyState mood="fix" title="حدث خطأ غير متوقع"
          text="يُرجى تحديث الصفحة. بياناتك وطلباتك محفوظة ولم تتأثر."
          action={<button className="btn btn-brand" onClick={() => { this.setState({ failed: false }); location.reload(); }}>حدّث الصفحة</button>} />
      </div>
    );
  }
}
