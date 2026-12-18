import { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Icon } from '../components/Icon';
import { Talloubi } from '../components/Talloubi';

const LINES = ['أهلاً بك', 'يسعدنا وجودك', 'كل ما تحتاجه في مكان واحد'];

export function Welcome() {
  const nav = useNavigate();
  const [i, setI] = useState(0);

  useEffect(() => {
    const mq = window.matchMedia('(prefers-reduced-motion: reduce)');
    let id = 0;
    const start = () => { window.clearInterval(id); if (!mq.matches) id = window.setInterval(() => setI((x) => (x + 1) % LINES.length), 2200); };
    start();
    mq.addEventListener('change', start);
    return () => { window.clearInterval(id); mq.removeEventListener('change', start); };
  }, []);

  const enter = () => { sessionStorage.setItem('talloubi-welcomed', '1'); nav('/home', { replace: true }); };

  return (
    <div className="welcome">
      <img src="./brand/logo.webp" alt="طلوبي TALLOUBI" className="welcome-logo" />
      <div className="welcome-door">
        <span className="bubble" aria-live="polite" key={i}>{LINES[i]}</span>
        <Talloubi mood="wave" size="lg" alt="شخصية طلوبي ترحّب بك" className="welcome-tl" />
      </div>
      <h1>مرحباً بك في طلوبي</h1>
      <p>مستلزمات الدراسة والتنظيم والإكسسوارات التقنية، مختارة بعناية في مكان واحد.</p>
      <button className="btn btn-white btn-block press" onClick={enter}>
        الدخول إلى المتجر <Icon name="arrow" />
      </button>
    </div>
  );
}
