import { Icon, type IconName } from './Icon';

/**
 * شخصية طلوبي حسب الموقف.
 * الصورة الأصلية لا تُعدَّل أبداً (لا رسم، ولا تلوين، ولا قلب يعكس الشعار):
 * المزاج يتغيّر بالحركة، وبأداة صغيرة بجانب الشخصية، وبفقاعة كلام اختيارية.
 *
 * لإضافة وضعية جديدة مرسومة رسمياً لاحقاً: ضع الملف في public/brand/ وأضف سطراً في POSES،
 * فيستخدمها هذا المزاج تلقائياً في كل الصفحات.
 */
import type { Mood } from '../lib/logic';
export type { Mood };
// الأمزجة: wave يرحّب · happy مبسوط · celebrate يحتفل · shop يتسوّق · search يدوّر · think يفكّر · wait يستنّى
// review يراجع · prepare يجهّز · ship يشحن · deliver وصل · fix يصلّح · quiet رايق · love يحب · secure يحمي · sorry متأسف

const ORIGINAL = './brand/mascot.webp';
const POSES: Partial<Record<Mood, string>> = {};

const PROP: Partial<Record<Mood, IconName>> = {
  shop: 'bag', search: 'search', think: 'help', wait: 'hourglass', review: 'receipt', prepare: 'box', ship: 'truck',
  deliver: 'home', fix: 'wrench', quiet: 'bell', secure: 'lock', sorry: 'chat', happy: 'check', love: 'heart',
};

/** المؤثرات الزخرفية حول الشخصية */
function Fx({ mood }: { mood: Mood }) {
  if (mood === 'celebrate') return <span className="tl-fx confetti" aria-hidden="true">{Array.from({ length: 10 }, (_, i) => <i key={i} />)}</span>;
  if (mood === 'love') return <span className="tl-fx hearts" aria-hidden="true">{[0, 1, 2].map((i) => <i key={i}><Icon name="heart" size={14} /></i>)}</span>;
  if (mood === 'happy' || mood === 'deliver') return <span className="tl-fx sparks" aria-hidden="true">{[0, 1, 2].map((i) => <i key={i}><Icon name="sparkle" size={14} /></i>)}</span>;
  if (mood === 'think') return <span className="tl-fx dots" aria-hidden="true"><i /><i /><i /></span>;
  if (mood === 'ship') return <span className="tl-fx road" aria-hidden="true" />;
  return null;
}

export function Talloubi({ mood = 'wave', size = 'md', say, alt = '', className = '' }: {
  mood?: Mood;
  size?: 'xs' | 'sm' | 'md' | 'lg';
  /** فقاعة كلام قصيرة فوق الشخصية */
  say?: string;
  /** وصف للقارئ الصوتي؛ فارغ عندما تكون الشخصية زخرفية بجانب نص يشرح الموقف */
  alt?: string;
  className?: string;
}) {
  const prop = PROP[mood];
  return (
    <span className={`tl tl-${mood} tl-${size} ${className}`.trim()} data-mood={mood}>
      {say && <span className="tl-say" aria-hidden={alt ? undefined : true}>{say}</span>}
      <span className="tl-stage">
        <img className="tl-img" src={POSES[mood] ?? ORIGINAL} alt={alt} draggable={false} />
        {prop && <span className="tl-prop" aria-hidden="true"><Icon name={prop} size={size === 'xs' ? 13 : size === 'sm' ? 16 : 20} /></span>}
        <Fx mood={mood} />
      </span>
    </span>
  );
}
