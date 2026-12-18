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
    { q: 'كيف نطلب؟', a: <>اختار المنتج واللون واضغط «أضف لطلبي». من «طلباتي» راجع المنتجات والكميات، وبعدها «كمّل الطلب»: اختار عنوان التوصيل وطريقة الدفع، راجع الملخص، وأكّد. رقم الطلب وكوده يبانولك على طول.</> },
    { q: 'كيف ندفع؟', a: <>{pay || 'الدفع عند الاستلام'}. لو اخترت التحويل المصرفي، بيانات الحساب تبانلك بعد ما تأكد الطلب، وترفق صورة الإيصال. الطلب يتحسب مدفوع لما نتأكد إن المبلغ وصلنا، ويوصلك إشعار.</> },
    { q: 'قداش التوصيل؟', a: active.length ? <>حسب مدينتك، ويبانلك قبل ما تأكد. مثلاً: {active.slice(0, 4).map((c) => `${c.name} ${formatPrice(c.fee)}`).join('، ')}{active.length > 4 ? '…' : ''}. ما لقيتش مدينتك؟ اختار «مدينة أخرى» ونتواصلو معاك على السعر.</> : <>حسب مدينتك، ويبانلك قبل ما تأكد الطلب.</> },
    { q: 'كيف نتابع طلبي؟', a: <>من «طلباتي» ← «تتبّع الطلبات». تلقى وين وصل طلبك، وسجل بكل تحديث بالتاريخ والوقت، ويوصلك إشعار مع كل خطوة.</> },
    { q: 'نقدر نلغي الطلب؟', a: <>أكيد، الإلغاء يتم عن طريقنا: افتح الطلب واضغط «اطلب الإلغاء عبر واتساب»، وفريقنا يراجعه ويرد عليك. {settings.pages.returns ? <Link to="/page/returns">سياسة الاستبدال والاسترجاع</Link> : null}</> },
    { q: 'وين الفاتورة؟', a: <>تبانلك في صفحة الطلب أول ما تستلمه، وتقدر تطبعها أو تحفظها PDF. ووقتها تقدر تقيّم المنتجات زادة.</> },
  ];
  return (
    <div className="page fade help">
      <div className="help-hero">
        <Talloubi mood="think" size="sm" />
        <div><h1>كيف نقدر نعاونك؟</h1><p className="muted">طلوبي جمعلك أهم الإجابات هنا، ولو تبي أكثر كلّمنا على واتساب.</p></div>
      </div>
      {wa && <a className="btn btn-brand btn-block" target="_blank" rel="noreferrer" href={whatsappLink(wa, 'السلام عليكم طلوبي، نحتاج مساعدة')}><Icon name="whatsapp" size={20} /> كلّم طلوبي على واتساب</a>}
      <h2 className="h2">خطوة بخطوة</h2>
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
