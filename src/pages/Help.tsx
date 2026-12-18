import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { useStore } from '../lib/store';
import { formatPrice, PAYMENT_LABEL, whatsappLink } from '../lib/logic';
import { WHATSAPP } from '../lib/firebase';

/** مركز المساعدة: شرح الطلب والدفع والتوصيل والتتبع والإلغاء + الأسئلة الشائعة من لوحة الإدارة + واتساب */
export function Help() {
  const { settings, cities } = useStore();
  const wa = settings.contact.whatsapp || WHATSAPP;
  const active = cities.filter((c) => c.active);
  const pay = [settings.payments.cod && PAYMENT_LABEL.cod, settings.payments.bank && PAYMENT_LABEL.bank].filter(Boolean).join(' أو ');
  const guides: { q: string; a: React.ReactNode }[] = [
    { q: 'كيف أطلب؟', a: <>اختر المنتج واللون ثم «أضف إلى السلة». من «طلباتي» راجع المنتجات والكميات، ثم «متابعة الطلب»: اختر عنوان التوصيل وطريقة الدفع، وراجع الملخص النهائي ثم أكّد. يظهر لك رقم الطلب وكوده مباشرة.</> },
    { q: 'ما طرق الدفع؟', a: <>{pay || 'الدفع عند الاستلام'}. في التحويل المصرفي تظهر لك بيانات الحساب بعد تأكيد الطلب، ثم ترفق صورة الإيصال. لا يُعتبر الطلب مدفوعاً حتى نتأكد من وصول المبلغ، ويصلك إشعار عند التأكيد.</> },
    { q: 'كم سعر التوصيل؟', a: active.length ? <>يُحسب حسب مدينتك ويظهر قبل التأكيد. مثلاً: {active.slice(0, 4).map((c) => `${c.name} ${formatPrice(c.fee)}`).join('، ')}{active.length > 4 ? '…' : ''}. إن لم تجد مدينتك اختر «مدينة أخرى» ونتواصل معك لتحديد السعر.</> : <>يُحسب حسب مدينتك ويظهر قبل تأكيد الطلب.</> },
    { q: 'كيف أتابع طلبي؟', a: <>من «طلباتي» ← «تتبّع الطلبات». تجد مرحلة الطلب الحالية وسجلاً زمنياً بكل تحديث مع التاريخ والوقت، ويصلك إشعار عند كل تغيير.</> },
    { q: 'هل أستطيع إلغاء الطلب؟', a: <>الإلغاء يتم عن طريقنا: افتح الطلب واضغط «طلب إلغاء الطلب عبر واتساب» وسنراجع طلبك ونرد عليك. {settings.pages.returns ? <Link to="/page/returns">سياسة الاستبدال والاسترجاع</Link> : null}</> },
    { q: 'متى أحصل على الفاتورة؟', a: <>تتوفر الفاتورة للطباعة أو الحفظ PDF بعد استلام الطلب، ويمكنك بعدها تقييم المنتجات.</> },
  ];
  return (
    <div className="page fade help">
      <div className="help-hero">
        <img src="./brand/mascot.webp" alt="" />
        <div><h1>كيف نقدر نساعدك؟</h1><p className="muted">إجابات سريعة، وإن احتجت أكثر كلّمنا على واتساب.</p></div>
      </div>
      {wa && <a className="btn btn-brand btn-block" target="_blank" rel="noreferrer" href={whatsappLink(wa, 'مرحباً طلوبي، أحتاج مساعدة')}><Icon name="whatsapp" size={20} /> تواصل مع خدمة العملاء</a>}
      <h2 className="h2">دليل الطلب</h2>
      <div className="faq">{guides.map((g) => <details key={g.q}><summary>{g.q}</summary><div className="sm">{g.a}</div></details>)}</div>
      {settings.faqs.length > 0 && (
        <>
          <h2 className="h2">الأسئلة الشائعة</h2>
          <div className="faq">{settings.faqs.map((f, i) => <details key={i}><summary>{f.q}</summary><p className="sm pre">{f.a}</p></details>)}</div>
        </>
      )}
      <h2 className="h2">السياسات</h2>
      <div className="stack sm-gap">
        <Link to="/page/returns" className="menu-row">الإلغاء والاستبدال والاسترجاع</Link>
        <Link to="/page/terms" className="menu-row">الشروط والأحكام</Link>
        <Link to="/page/privacy" className="menu-row">سياسة الخصوصية</Link>
      </div>
    </div>
  );
}
