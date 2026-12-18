import { useState } from 'react';
import { activeCities, formatPrice, searchCities } from '../lib/logic';
import type { City } from '../lib/types';

/** اختيار المدينة من القائمة المعتمدة في لوحة الإدارة، أو «مدينة أخرى» مع كتابة الاسم */
export function CityPicker({ cities, cityId, other, onChange, showFee, errCity, errOther }: {
  cities: City[];
  /** '' = لم يُختر، 'other' = مدينة أخرى، أو معرّف المدينة */
  cityId: string;
  other: string;
  onChange: (cityId: string, other: string) => void;
  showFee?: boolean;
  errCity?: string;
  errOther?: string;
}) {
  const all = activeCities(cities);
  const [q, setQ] = useState('');
  // البحث يصفّي القائمة؛ المدينة المختارة تبقى ظاهرة دائماً
  const found = searchCities(all, q);
  const list = found.some((c) => c.id === cityId) ? found : [...all.filter((c) => c.id === cityId), ...found];
  return (
    <>
      {all.length > 5 && (
        <div className="city-search">
          <input type="search" aria-label="ابحث عن مدينة" placeholder="اكتب اسم مدينتك…" value={q} onChange={(e) => {
            const v = e.target.value; setQ(v);
            const m = searchCities(all, v);
            if (v.trim() && m.length === 1 && m[0].id !== cityId) onChange(m[0].id, other);
          }} />
          {q.trim() && !found.length && <small className="muted">ما لقيناش مدينة بالاسم هذا. اختار «مدينة أخرى» واكتب اسمها.</small>}
        </div>
      )}
      <label className={errCity ? 'field has-err' : 'field'}>
        <span>المدينة</span>
        <select aria-label="المدينة" value={cityId} onChange={(e) => onChange(e.target.value, other)} aria-invalid={!!errCity}>
          <option value="">اختار مدينتك</option>
          {list.map((c) => <option key={c.id} value={c.id}>{c.name}{showFee ? ` — توصيل ${formatPrice(c.fee)}` : ''}</option>)}
          <option value="other">مدينة أخرى</option>
        </select>
        {errCity && <small className="err">{errCity}</small>}
      </label>
      {cityId === 'other' && (
        <label className={errOther ? 'field has-err' : 'field'}>
          <span>اسم مدينتك</span>
          <input value={other} onChange={(e) => onChange(cityId, e.target.value)} placeholder="اكتب اسم المدينة" aria-invalid={!!errOther} />
          {errOther && <small className="err">{errOther}</small>}
        </label>
      )}
    </>
  );
}

/** يحوّل اختيار المدينة إلى اسم ومعرّف للحفظ */
export function resolveCity(cities: City[], cityId: string, other: string): { city: string; cityId: string | null } {
  if (cityId === 'other' || !cityId) return { city: other.trim(), cityId: null };
  const c = cities.find((x) => x.id === cityId);
  return { city: c?.name ?? '', cityId: c ? c.id : null };
}

/** القيمة الابتدائية لاختيار المدينة من ملف المستخدم */
export function initialCity(cities: City[], userCityId?: string | null, userCity?: string): { cityId: string; other: string } {
  if (userCityId && activeCities(cities).some((c) => c.id === userCityId)) return { cityId: userCityId, other: '' };
  if (userCity) {
    const byName = activeCities(cities).find((c) => c.name === userCity);
    return byName ? { cityId: byName.id, other: '' } : { cityId: 'other', other: userCity };
  }
  return { cityId: '', other: '' };
}
