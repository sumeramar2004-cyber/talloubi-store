import { useEffect, useState } from 'react';
import { Icon } from './Icon';
import { installPrompt, isIos, isStandalone, onInstallChange } from '../lib/pwa';

/** زر تثبيت المتجر كتطبيق (أندرويد) أو تعليمات الإضافة للشاشة الرئيسية (آيفون) */
export function InstallApp() {
  const [, force] = useState(0);
  const [showIos, setShowIos] = useState(false);
  useEffect(() => onInstallChange(() => force((x) => x + 1)), []);
  if (isStandalone()) return null;
  const prompt = installPrompt();
  if (prompt) {
    return <button className="menu-row" onClick={async () => { await prompt.prompt(); force((x) => x + 1); }}><Icon name="download" /> تثبيت طلوبي كتطبيق على هاتفك</button>;
  }
  if (!isIos()) return null;
  return (
    <>
      <button className="menu-row" onClick={() => setShowIos((x) => !x)} aria-expanded={showIos}><Icon name="download" /> إضافة طلوبي إلى الشاشة الرئيسية</button>
      {showIos && <p className="note sm">في Safari، اضغط زر المشاركة <strong>⎋</strong> أسفل الشاشة، ثم اختر «إضافة إلى الشاشة الرئيسية». سيعمل المتجر بعدها كتطبيق.</p>}
    </>
  );
}
