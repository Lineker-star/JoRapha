import { useTranslations } from 'next-intl';
import type { ReactNode } from 'react';

const box =
  'mt-1 block w-full rounded-xl border border-slate-300 bg-white px-3 text-base focus:border-brand-600 focus:ring-2 focus:ring-brand-100 focus:outline-none';

export function SelectField({
  label,
  name,
  options,
  defaultValue = '',
  placeholder,
}: {
  label: string;
  name: string;
  options: { value: string; label: string }[];
  defaultValue?: string;
  placeholder?: string;
}) {
  return (
    <label className="block text-sm font-semibold text-ink-900">
      {label}
      <select name={name} required defaultValue={defaultValue} className={`${box} min-h-12`}>
        {placeholder ? (
          <option value="" disabled>
            {placeholder}
          </option>
        ) : null}
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </label>
  );
}

export function TextArea({
  label,
  hint,
  name = 'body',
  minLength = 2,
}: {
  label: string;
  hint?: ReactNode;
  name?: string;
  minLength?: number;
}) {
  return (
    <label className="block text-sm font-semibold text-ink-900">
      {label}
      <textarea
        name={name}
        required
        minLength={minLength}
        maxLength={2000}
        rows={4}
        className={`${box} py-2 font-normal`}
      />
      {hint ? <span className="mt-1 block font-normal text-ink-600">{hint}</span> : null}
    </label>
  );
}

/** The emergency text of the app, next to every place where people write. */
export function Emergency() {
  const t = useTranslations('app');
  return (
    <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-950">
      {t('emergency')}
    </p>
  );
}
