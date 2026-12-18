import { useId, useRef, useState } from 'react';
import { activeCities, formatPrice, normalizeArabic, searchCities } from '../lib/logic';
import type { City } from '../lib/types';

/**
 * حقل مدينة واحد قابل للبحث: يكتب العميل اسم مدينته فتظهر المدن المطابقة تحته.
 * المطابقة الوحيدة أو التامة تُختار تلقائياً، وإن لم توجد مدينة بالاسم المكتوب
 * يُعتمد الاسم تلقائياً كـ«مدينة أخرى» (تُحدَّد رسوم توصيلها بالتواصل).
 */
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
  const listId = useId();
  const inputRef = useRef<HTMLInputElement>(null);
  const [open, setOpen] = useState(false);
  const [text, setText] = useState('');
  // يبدأ التصفية بعد أول كتابة؛ عند فتح الحقل تظهر كل المدن
  const [typed, setTyped] = useState(false);
  const selected = all.find((c) => c.id === cityId);
  const label = selected ? selected.name : cityId === 'other' ? other : '';
  const shown = open ? text : label;
  const filtering = open && typed && !!text.trim();
  const matches = filtering ? searchCities(all, text) : all;
  const err = errCity || (cityId === 'other' ? errOther : undefined);

  const type = (v: string) => {
    setText(v); setOpen(true); setTyped(true);
    const t = normalizeArabic(v);
    if (!t) return onChange('', '');
    const m = searchCities(all, v);
    const exact = m.find((c) => normalizeArabic(c.name) === t);
    if (exact) onChange(exact.id, '');
    else if (m.length === 1) onChange(m[0].id, '');
    else if (m.length === 0) onChange('other', v.trim());
    else onChange('', '');
  };
  const pick = (c: City) => { onChange(c.id, ''); setText(c.name); setOpen(false); inputRef.current?.blur(); };
  const pickOther = () => {
    const name = text.trim() && !all.some((c) => c.name === text.trim()) ? text.trim() : '';
    onChange('other', name); setText(name); setOpen(true); inputRef.current?.focus();
  };

  return (
    <div className={err ? 'field city-field has-err' : 'field city-field'}>
      <label htmlFor={listId + 'in'}>المدينة</label>
      <input id={listId + 'in'} ref={inputRef} type="text" enterKeyHint="search" role="combobox" aria-label="المدينة" autoComplete="off"
        aria-autocomplete="list" aria-expanded={open} aria-controls={listId} aria-invalid={!!err}
        placeholder={all.length ? 'ابحث عن مدينتك أو اكتب اسمها' : 'اكتب اسم مدينتك'}
        value={shown}
        onFocus={() => { setText(label); setTyped(false); setOpen(true); }}
        onBlur={() => setOpen(false)}
        onChange={(e) => type(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') { e.preventDefault(); if (matches.length && text.trim()) pick(matches[0]); else inputRef.current?.blur(); }
          if (e.key === 'Escape') inputRef.current?.blur();
        }} />
      {open && all.length > 0 && (
        <ul className="city-list" id={listId} role="listbox" aria-label="المدن المتاحة للتوصيل">
          {matches.map((c) => (
            <li key={c.id} role="option" aria-selected={c.id === cityId} className={c.id === cityId ? 'on' : ''}
              onMouseDown={(e) => e.preventDefault()} onClick={() => pick(c)}>
              <span>{c.name}</span>{showFee && <small>توصيل {formatPrice(c.fee)}</small>}
            </li>
          ))}
          {!matches.length && (
            <li className="city-none" aria-disabled="true">
              «{text.trim()}» غير موجودة في قائمة التوصيل، وستُعتمد كمدينة أخرى.
            </li>
          )}
          {matches.length > 0 && (
            <li role="option" aria-selected={cityId === 'other'} className="city-other" onMouseDown={(e) => e.preventDefault()} onClick={pickOther}>
              مدينتي غير موجودة في القائمة
            </li>
          )}
        </ul>
      )}
      {!open && cityId === 'other' && other.trim() && <small className="muted">مدينة غير مدرجة في قائمة التوصيل</small>}
      {err && <small className="err">{err}</small>}
    </div>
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
