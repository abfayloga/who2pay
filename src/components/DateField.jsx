import { formatDate, toIsoDate } from '../utils/formatDate';
import { fieldClass } from '../utils/uiClasses';

export default function DateField({
  id,
  value,
  onChange,
  required = false,
  label,
  labelClassName = 'mb-2 block text-sm font-semibold text-[#334155]',
}) {
  const iso = toIsoDate(value);
  const formatted = iso ? formatDate(iso) : '';

  return (
    <div className="min-w-0 max-w-full">
      {label && <label htmlFor={id} className={labelClassName}>{label}</label>}
      <input
        id={id}
        type="date"
        required={required}
        value={iso}
        onChange={(event) => onChange(toIsoDate(event.target.value))}
        aria-label={formatted ? `${label || 'Date'} ${formatted}` : (label || 'Date')}
        className={`${fieldClass} date-picker-input box-border min-h-[44px] w-full max-w-full`}
      />
    </div>
  );
}
