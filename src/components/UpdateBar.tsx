import { useEffect, useState } from 'react';
import { isUpdateReady, onUpdateReady } from '../lib/pwa';

/** شريط يظهر عند نشر إصدار أحدث من المتجر، ويحدّث الصفحة بضغطة من المستخدم */
export function UpdateBar() {
  const [ready, setReady] = useState(isUpdateReady);
  useEffect(() => onUpdateReady(() => setReady(true)), []);
  if (!ready) return null;
  return (
    <div className="update-bar" role="status">
      <span>يتوفر إصدار أحدث من المتجر</span>
      <button type="button" className="btn btn-brand btn-sm" onClick={() => window.location.reload()}>تحديث الآن</button>
    </div>
  );
}
