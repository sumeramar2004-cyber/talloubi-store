import { activeCities, formatPrice } from '../lib/logic';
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
  const list = activeCities(cities);
  return (
    <>
      <label className={errCity ? 'field has-err' : 'field'}>
        <span>المدينة</span>
        <select aria-label="المدينة" value={cityId} onChange={(e) => onChange(e.target.value, other)} aria-invalid={!!errCity}>
          <option value="">اختر المدينة</option>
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
