import { Component, type ReactNode } from 'react';
import { Link } from 'react-router-dom';
import { EmptyState } from '../components/ProductCard';

/** رابط غير موجود: طلوبي يدوّر معاك ويرجّعك للمتجر */
export function NotFound() {
  return (
    <div className="page fade err-page">
      <EmptyState mood="search" say="وين مشينا؟" title="الصفحة هذي مش موجودة"
        text="يمكن الرابط فيه غلطة أو الصفحة تبدّلت. يلا نرجعوك للمتجر."
        action={<Link to="/home" className="btn btn-brand">ارجع للرئيسية</Link>} />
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
        <EmptyState mood="fix" say="لحظة، نصلّحها…" title="صار خلل بسيط"
          text="طلوبي يصلّح فيه توا. حدّث الصفحة وإن شاء الله ترجع تمام، وبياناتك وطلباتك محفوظة."
          action={<button className="btn btn-brand" onClick={() => { this.setState({ failed: false }); location.reload(); }}>حدّث الصفحة</button>} />
      </div>
    );
  }
}
