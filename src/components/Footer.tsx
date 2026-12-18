import { Link } from 'react-router-dom';
import { Icon, type IconName } from './Icon';
import { activeCities, isHttpsUrl, PAYMENT_LABEL, whatsappLink } from '../lib/logic';
import { useStore } from '../lib/store';
import { WHATSAPP } from '../lib/firebase';

const LINKS: [string, string][] = [
  ['/home', 'الرئيسية'], ['/shop', 'المتجر'], ['/account', 'حسابي'], ['/orders?tab=cart', 'طلبك الحالي'], ['/orders?tab=orders', 'تتبع الطلب'], ['/help', 'مركز المساعدة'],
  ['/page/privacy', 'سياسة الخصوصية'], ['/page/terms', 'الشروط والأحكام'], ['/page/returns', 'سياسة الاسترجاع'], ['/page/faq', 'الأسئلة الشائعة'],
];

/** العدد بصيغة عربية صحيحة: مدينة واحدة، مدينتين، 3 مدن، 11 مدينة */
function citiesCount(n: number): string {
  if (n === 1) return 'مدينة واحدة';
  if (n === 2) return 'مدينتين';
  if (n <= 10) return `${n} مدن`;
  return `${n} مدينة`;
}

export function Footer() {
  const { settings, cities } = useStore();
  const c = settings.contact;
  const wa = c.whatsapp || WHATSAPP;
  // تظهر فقط الحسابات التي أضافها المدير في لوحة الإدارة
  const social: { href: string; label: string; icon: IconName }[] = [
    ...(wa ? [{ href: whatsappLink(wa), label: 'واتساب', icon: 'whatsapp' as const }] : []),
    ...(isHttpsUrl(c.instagram) ? [{ href: c.instagram, label: 'إنستغرام', icon: 'instagram' as const }] : []),
    ...(isHttpsUrl(c.facebook) ? [{ href: c.facebook, label: 'فيسبوك', icon: 'facebook' as const }] : []),
    ...(isHttpsUrl(c.tiktok) ? [{ href: c.tiktok, label: 'تيك توك', icon: 'tiktok' as const }] : []),
  ];
  const pays = (['cod', 'bank'] as const).filter((m) => settings.payments[m]);
  const nCities = activeCities(cities).length;
  const year = new Date().getFullYear();

  return (
    <footer className="site-foot">
      <div className="sf-about">
        <div className="sf-brand">
          <img src="./brand/logo.webp" alt="طلوبي" className="sf-logo" />
          <img src="./brand/mascot.webp" alt="" className="sf-mascot" />
        </div>
        <p className="sf-slogan">طلوبي.. نرتب تفاصيلك، لتتفرغ لطموحك.</p>
        <p className="sf-text">{settings.about || 'متجر متخصص في مستلزمات الدراسة والتنظيم والإكسسوارات التقنية.'}</p>
        {social.length > 0 && (
          <div className="sf-social" aria-label="تواصل معنا">
            {social.map((s) => <a key={s.label} href={s.href} target="_blank" rel="noreferrer" aria-label={s.label} title={s.label}><Icon name={s.icon} size={20} /></a>)}
          </div>
        )}
      </div>

      <nav className="sf-links" aria-label="روابط مهمة">
        <h3>روابط مهمة</h3>
        <ul>{LINKS.map(([to, label]) => <li key={to}><Link to={to}>{label}</Link></li>)}</ul>
      </nav>

      <div className="sf-info">
        {pays.length > 0 && (<div><h3>طرق الدفع</h3><p>{pays.map((m) => PAYMENT_LABEL[m]).join(' · ')}</p></div>)}
        <div>
          <h3>التوصيل</h3>
          <p>{settings.deliveryNote || (nCities ? `نوصّل إلى ${citiesCount(nCities)}، ويظهر سعر التوصيل قبل تأكيد الطلب. للمدن الأخرى يُحدَّد السعر بالتواصل معنا.` : 'يُحسب سعر التوصيل حسب المدينة ويظهر قبل تأكيد الطلب.')}</p>
        </div>
      </div>

      <p className="sf-copy" dir="ltr">© {year} TALLOUBI · Dream it · Plan it · Do it</p>
    </footer>
  );
}
