import { Link, Navigate, useNavigate } from 'react-router-dom';
import { Icon, type IconName } from '../components/Icon';
import { EmptyState } from '../components/ProductCard';
import { deleteNotification } from '../lib/api-extra';
import { useStore } from '../lib/store';

const ICON: Record<string, IconName> = { order: 'box', payment: 'bank', promo: 'tag', product: 'star', stock: 'bell', message: 'chat' };
const when = (ms: number) => {
  const m = Math.round((Date.now() - ms) / 60000);
  if (m < 1) return 'الآن';
  if (m < 60) return `منذ ${m} دقيقة`;
  if (m < 1440) return `منذ ${Math.round(m / 60)} ساعة`;
  return new Date(ms).toLocaleDateString('ar-LY', { day: 'numeric', month: 'short' });
};

/** الإشعارات: الطلبات والدفع (شخصية) + العروض والمنتجات الجديدة (عامة) */
export function Notifications() {
  const { user, authReady, notifications, broadcasts, readBroadcasts, unread, markAllRead, markRead, showToast } = useStore();
  const nav = useNavigate();
  if (!authReady) return <div className="page"><div className="skel tall" /></div>;
  if (!user) return <Navigate to="/login?next=/notifications" replace />;
  const items = [
    ...notifications.map((n) => ({ id: n.id, title: n.title, body: n.body, link: n.link, type: n.type, code: n.code, at: n.createdAt, read: n.read, personal: true })),
    ...broadcasts.map((b) => ({ id: b.id, title: b.title, body: b.body, link: b.link, type: b.type, code: undefined, at: b.at, read: readBroadcasts.includes(b.id), personal: false })),
  ].sort((a, b) => b.at - a.at);
  return (
    <div className="page fade">
      {items.length > 0 && (
        <div className="row-between">
          <span className="muted sm">{unread ? `${unread} غير مقروء` : 'جميع الإشعارات مقروءة'}</span>
          {unread > 0 && <button className="link-btn sm" onClick={markAllRead}>تحديد الكل كمقروء</button>}
        </div>
      )}
      {!items.length ? <EmptyState mood="quiet" title="لا توجد إشعارات" text="ستصلك هنا تحديثات طلباتك وعروض المتجر." action={<Link to="/shop" className="btn btn-brand">تصفّح المنتجات</Link>} /> : (
        <ul className="notifs">
          {items.map((n) => (
            <li key={n.id} className={`${n.read ? 'notif' : 'notif unread'}${n.code ? ' has-code' : ''}`}>
              <button className="notif-main" onClick={() => { markRead(n.id); if (n.link) nav(n.link); }}>
                <span className="notif-ic"><Icon name={ICON[n.type] ?? 'bell'} size={18} /></span>
                <span className="grow">{n.type === 'message' && <span className="notif-tag">إشعار خاص</span>}<strong>{n.title}</strong>{n.body && <small className="notif-body">{n.body}</small>}<small className="muted">{when(n.at)}</small></span>
                {!n.read && <span className="dot" aria-label="غير مقروء" />}
              </button>
              {n.personal && <button className="icon-btn sm" aria-label={`حذف إشعار ${n.title}`} onClick={() => void deleteNotification(n.id)}><Icon name="close" size={16} /></button>}
              {n.code && (
                <div className="notif-code">
                  <span>كود الخصم: <strong dir="ltr">{n.code}</strong></span>
                  <button type="button" className="btn btn-outline btn-sm" onClick={() => {
                    markRead(n.id);
                    void navigator.clipboard?.writeText(n.code!).then(() => showToast('تم نسخ كود الخصم'), () => showToast(`كود الخصم: ${n.code}`));
                  }}><Icon name="copy" size={16} /> نسخ الكود</button>
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
