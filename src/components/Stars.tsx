/** عرض التقييم بالنجوم، أو اختياره عند تمرير onPick */
export function Stars({ value, onPick, size = 18, label }: { value: number; onPick?: (n: number) => void; size?: number; label?: string }) {
  const full = Math.round(value);
  if (!onPick) {
    return (
      <span className="stars" role="img" aria-label={label ?? `التقييم ${value} من 5`} style={{ fontSize: size }}>
        {[1, 2, 3, 4, 5].map((i) => <span key={i} className={i <= full ? 'on' : ''}>★</span>)}
      </span>
    );
  }
  return (
    <span className="stars pick" role="radiogroup" aria-label={label ?? 'اختر التقييم'} style={{ fontSize: size }}>
      {[1, 2, 3, 4, 5].map((i) => (
        <button key={i} type="button" role="radio" aria-checked={i === full} aria-label={`${i} من 5`} className={i <= full ? 'on' : ''} onClick={() => onPick(i)}>★</button>
      ))}
    </span>
  );
}
