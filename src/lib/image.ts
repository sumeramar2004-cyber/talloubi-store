/**
 * ضغط الصور في المتصفح وتحويلها إلى data URL (WebP أو JPEG) لحفظها في Firestore.
 * السبب: Firebase Storage غير متاح في خطة Spark المجانية.
 * الحد الأقصى لمستند Firestore هو 1MB، لذلك نضغط الصورة حتى تقل عن maxBytes.
 */
export class ImageError extends Error {}

const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp', 'image/heic', 'image/heif'];

function loadImage(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => { URL.revokeObjectURL(url); resolve(img); };
    img.onerror = () => { URL.revokeObjectURL(url); reject(new ImageError('تعذّر فتح الصورة. يُرجى اختيار صورة بصيغة JPG أو PNG.')); };
    img.src = url;
  });
}

/** طول نص data URL بالبايت تقريباً (ASCII) */
export const dataUrlBytes = (s: string) => s.length;

export async function compressImage(file: File, { maxDim = 1400, maxBytes = 700_000 } = {}): Promise<string> {
  if (!file.type.startsWith('image/') || (file.type && !ACCEPTED.includes(file.type) && file.type !== 'image/jpg')) {
    throw new ImageError('الملف المحدد ليس صورة. يُرجى اختيار صورة بصيغة JPG أو PNG أو WebP.');
  }
  if (file.size > 20 * 1024 * 1024) throw new ImageError('حجم الصورة يتجاوز الحد المسموح (20MB). يُرجى اختيار صورة أصغر.');
  const img = await loadImage(file);
  let dim = maxDim;
  for (let attempt = 0; attempt < 6; attempt++) {
    const scale = Math.min(1, dim / Math.max(img.naturalWidth, img.naturalHeight));
    const w = Math.max(1, Math.round(img.naturalWidth * scale));
    const h = Math.max(1, Math.round(img.naturalHeight * scale));
    const canvas = document.createElement('canvas');
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new ImageError('المتصفح الحالي لا يدعم معالجة الصور. يُرجى استخدام Safari أو Chrome.');
    ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, w, h);
    ctx.drawImage(img, 0, 0, w, h);
    for (const q of [0.82, 0.7, 0.58, 0.45]) {
      let out = canvas.toDataURL('image/webp', q);
      // Safari القديم لا يدعم WebP فيُرجع PNG — نستخدم JPEG بدلاً منه
      if (!out.startsWith('data:image/webp')) out = canvas.toDataURL('image/jpeg', q);
      if (dataUrlBytes(out) <= maxBytes) return out;
    }
    dim = Math.round(dim * 0.75);
  }
  throw new ImageError('حجم الصورة كبير. يُرجى اختيار صورة أصغر.');
}
