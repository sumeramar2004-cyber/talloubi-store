import { Link } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Talloubi } from '../components/Talloubi';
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
    { q: 'كيف أطلب؟', a: <>اختر المنتج واللون ثم اضغط «أضف إلى الطلب». من «طلباتي» راجع المنتجات والكميات، ثم اضغط «متابعة الطلب» لاختيار عنوان التوصيل وطريقة الدفع. بعد مراجعة الملخص وتأكيد الطلب، يظهر لك رقم الطلب وكوده مباشرة.</> },
    { q: 'ما طرق الدفع المتاحة؟', a: <>{pay || 'الدفع عند الاستلام'}. عند اختيار التحويل المصرفي تظهر بيانات الحساب بعد تأكيد الطلب، ثم ترفق صورة الإيصال. يُعدّ الطلب مدفوعاً بعد التحقق من وصول المبلغ، ويصلك إشعار بذلك.</> },
    { q: 'كم تبلغ رسوم التوصيل؟', a: active.length ? <>تُحسب حسب المدينة وتظهر قبل تأكيد الطلب، ومنها: {active.slice(0, 4).map((c) => `${c.name} ${formatPrice(c.fee)}`).join('، ')}{active.length > 4 ? '…' : ''}. إن لم تجد مدينتك، اختر «مدينة أخرى» وسنتواصل معك لتحديد الرسوم.</> : <>حسب مدينتك، ويبانلك قبل ما تأكد الطلب.</> },
    { q: 'كيف أتابع طلبي؟', a: <>من «طلباتي» ← «تتبّع الطلبات». تجد المرحلة الحالية لطلبك وسجلاً بكل تحديث مع التاريخ والوقت، ويصلك إشعار عند كل تغيير.</> },
    { q: 'هل يمكنني إلغاء الطلب؟', a: <>يتم الإلغاء عن طريق فريقنا: افتح الطلب واضغط «طلب إلغاء الطلب عبر واتساب»، وسنراجع طلبك ونتواصل معك. {settings.pages.returns ? <Link to="/page/returns">سياسة الاستبدال والاسترجاع</Link> : null}</> },
    { q: 'متى تتوفر الفاتورة؟', a: <>تتوفر الفاتورة في صفحة الطلب بعد استلامه، ويمكنك طباعتها أو حفظها بصيغة PDF. ويمكنك حينها تقييم المنتجات أيضاً.</> },
  ];
  return (
    <div className="page fade help">
      <div className="help-hero">
        <Talloubi mood="think" size="sm" />
        <div><h1>كيف يمكننا مساعدتك؟</h1><p className="muted">تجد هنا إجابات أكثر الأسئلة شيوعاً، ويمكنك التواصل معنا عبر واتساب لأي استفسار آخر.</p></div>
      </div>
      {wa && <a className="btn btn-brand btn-block" target="_blank" rel="noreferrer" href={whatsappLink(wa, 'السلام عليكم، أحتاج إلى مساعدة')}><Icon name="whatsapp" size={20} /> تواصل مع خدمة العملاء</a>}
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
