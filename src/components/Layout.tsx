import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useEffect } from 'react';
import { Icon, type IconName } from './Icon';
import { useStore } from '../lib/store';
import { hasRole } from '../lib/logic';
import { isConfigured, WHATSAPP } from '../lib/firebase';
import { whatsappLink } from '../lib/logic';
import { Footer } from './Footer';

const TABS: { to: string; label: string; icon: IconName; match: string[] }[] = [
  { to: '/home', label: 'الرئيسية', icon: 'home', match: ['/home'] },
  { to: '/shop', label: 'التسوق', icon: 'grid', match: ['/shop', '/categories', '/product', '/preorders'] },
  { to: '/cart', label: 'السلة', icon: 'bag', match: ['/cart', '/checkout'] },
  { to: '/account', label: 'حسابي', icon: 'user', match: ['/account', '/login', '/order', '/admin'] },
];

const TITLES: [string, string][] = [
  ['/shop', 'المنتجات'], ['/categories', 'التصنيفات'], ['/product', 'تفاصيل المنتج'], ['/cart', 'السلة'],
  ['/checkout', 'إتمام الطلب'], ['/login', 'حسابي'], ['/account', 'حسابي'], ['/order', 'طلبك'],
  ['/preorders', 'الحجز المسبق'], ['/admin', 'لوحة الإدارة'], ['/page', 'طلوبي'], ['/favorites', 'المفضّلة'],
];

export function Layout() {
  const { pathname } = useLocation();
  const nav = useNavigate();
  const { count, toast, user, settings, attention } = useStore();
  const alertN = attention.newOrders + attention.reviews;
  const isHome = pathname === '/home';
  const title = TITLES.find(([p]) => pathname.startsWith(p))?.[1] ?? '';
  const showBack = /^\/(product|checkout|order|admin|login|preorders|categories|page|favorites)/.test(pathname);
  const showFooter = /^\/(home|shop|categories|preorders|account|page)/.test(pathname);
  const wa = settings.contact.whatsapp || WHATSAPP;

  const { hash } = useLocation();
  useEffect(() => {
    if (hash) { const el = document.getElementById(hash.slice(1)); if (el) { el.scrollIntoView(); return; } }
    window.scrollTo({ top: 0 });
  }, [pathname, hash]);

  return (
    <div className="app">
      {!isConfigured && <div className="preview-bar">وضع المعاينة · البيانات محلية على جهازك فقط</div>}
      <header className="topbar">
        <div className="topbar-in">
          {showBack ? (
            <button className="icon-btn" aria-label="رجوع" onClick={() => (history.length > 1 ? nav(-1) : nav('/home'))}><Icon name="back" /></button>
          ) : (
            <Link to="/home" aria-label="طلوبي — الرئيسية"><img src="./brand/logo.webp" alt="طلوبي" className="topbar-logo" /></Link>
          )}
          {!isHome && <h1 className="topbar-title">{title}</h1>}
          <nav className="top-links" aria-label="روابط سطح المكتب">
            {TABS.map((t) => <NavLink key={t.to} to={t.to}>{t.label}</NavLink>)}
            {hasRole(user?.role, 'staff') && <NavLink to="/admin">الإدارة{alertN > 0 && <span className="nav-count">{alertN}</span>}</NavLink>}
          </nav>
          <Link to="/shop?focus=1" className="icon-btn" aria-label="بحث"><Icon name="search" /></Link>
        </div>
      </header>

      <main className="main" key={pathname}>
        <Outlet />
        {showFooter && <Footer />}
      </main>

      <nav className="bottom-nav" aria-label="التنقل الرئيسي">
        {TABS.map((t) => {
          const on = t.match.some((m) => pathname.startsWith(m));
          return (
            <NavLink key={t.to} to={t.to} className={on ? 'tab on' : 'tab'} aria-current={on ? 'page' : undefined}>
              <span className="tab-ic"><Icon name={t.icon} /></span>
              {t.label}
              {t.to === '/cart' && count > 0 && <span className="badge" aria-label={`${count} في السلة`}>{count}</span>}
              {t.to === '/account' && alertN > 0 && <span className="badge" aria-label={`${alertN} طلبات تحتاج انتباهك`}>{alertN}</span>}
            </NavLink>
          );
        })}
      </nav>

      {isHome && wa && <a className="wa-fab" href={whatsappLink(wa)} target="_blank" rel="noreferrer" aria-label="تواصل معنا عبر واتساب">
        <Icon name="chat" size={22} />
      </a>}

      {toast && <div className="toast" role="status">{toast}</div>}
    </div>
  );
}
