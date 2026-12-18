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
    return <button className="menu-row" onClick={async () => { await prompt.prompt(); force((x) => x + 1); }}><Icon name="download" /> خلّي طلوبي تطبيق على تليفونك</button>;
  }
  if (!isIos()) return null;
  return (
    <>
      <button className="menu-row" onClick={() => setShowIos((x) => !x)} aria-expanded={showIos}><Icon name="download" /> حط طلوبي في الشاشة الرئيسية</button>
      {showIos && <p className="note sm">في Safari اضغط زر المشاركة <strong>⎋</strong> تحت، واختار «إضافة إلى الشاشة الرئيسية». ومن بعدها يفتح طلوبي كأنه تطبيق.</p>}
    </>
  );
}
