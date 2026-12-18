import type { Category, Product } from './types';

/**
 * بيانات «وضع المعاينة» فقط: تُستخدم محلياً في المتصفح عندما لا تكون إعدادات Firebase موجودة.
 * لا تُكتب أبداً في قاعدة بيانات Firestore.
 */
export const PREVIEW_CATEGORIES: Category[] = [
  { id: 'desk', name: 'مكتبي', note: 'تنظيم وأدوات مكتب', image: './brand/cat_desk.webp', order: 1, tone: 'cream' },
  { id: 'bags', name: 'حقائبي', note: 'حقائب ومنظمات', image: './brand/cat_bags.webp', order: 2, tone: 'cream' },
  { id: 'tech', name: 'تقنياتي', note: 'سماعات · شواحن · حوامل', image: './brand/cat_tech.webp', order: 3, tone: 'cream' },
];

export const PREVIEW_PRODUCTS: Product[] = [
  {
    id: 'ipad-organizer',
    name: 'حقيبة ومنظم ايباد وشيتات',
    description: 'حقيبة أنيقة بجيوب داخلية منظمة للآيباد والشيتات والأقلام والشاحن، تحمي أجهزتك وترتب يومك الدراسي.',
    categoryId: 'bags',
    price: 95,
    images: ['black', 'pink', 'blue', 'gray', 'inside', 'lifestyle'].map((n) => `./products/ipad-sleeve-${n}.webp`),
    variants: [
      { id: 'black', name: 'أسود', hex: '#1E1E1E', image: './products/ipad-sleeve-black.webp', stock: 6 },
      { id: 'blue', name: 'أزرق', hex: '#A9C7E8', image: './products/ipad-sleeve-blue.webp', stock: 4 },
      { id: 'pink', name: 'وردي', hex: '#EBC3CC', image: './products/ipad-sleeve-pink.webp', stock: 3 },
      { id: 'gray', name: 'رمادي', hex: '#C9C9CB', image: './products/ipad-sleeve-gray.webp', stock: 0 },
    ],
    featured: true,
    preorder: false,
    active: true,
    createdAt: 1765000000000,
  },
];
