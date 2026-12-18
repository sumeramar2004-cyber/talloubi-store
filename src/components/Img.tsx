import { useEffect, useState, type ImgHTMLAttributes } from 'react';
import { IMG_REF, resolveImage } from '../lib/api';

/** يعرض صورة عادية أو صورة مخزّنة في Firestore (مرجع fs:ID) مع تحميل كسول */
export function Img({ src, ...rest }: ImgHTMLAttributes<HTMLImageElement> & { src?: string }) {
  const isRef = !!src && src.startsWith(IMG_REF);
  const [url, setUrl] = useState<string | undefined>(isRef ? undefined : src);
  useEffect(() => {
    if (!src) { setUrl(undefined); return; }
    if (!src.startsWith(IMG_REF)) { setUrl(src); return; }
    let live = true;
    setUrl(undefined);
    resolveImage(src).then((u) => { if (live) setUrl(u || './brand/mascot.webp'); }).catch(() => { if (live) setUrl('./brand/mascot.webp'); });
    return () => { live = false; };
  }, [src]);
  if (!url) return <span className={`img-loading ${rest.className ?? ''}`} aria-hidden="true" />;
  return <img src={url} {...rest} />;
}
