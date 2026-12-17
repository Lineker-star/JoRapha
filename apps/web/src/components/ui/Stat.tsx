import { Link } from '@/i18n/navigation';

import { Icon, type IconName } from './Icon';

const tones = {
  brand: 'bg-brand-100 text-brand-800',
  amber: 'bg-amber-100 text-amber-900',
  slate: 'bg-slate-200 text-ink-700',
  red: 'bg-red-100 text-red-800',
};

/** One number on a dashboard. `value` null: it could not be read, and must not look like zero. */
export function Stat({
  label,
  value,
  unavailable,
  icon,
  tone = 'brand',
  href,
}: {
  label: string;
  value: number | string | null;
  unavailable: string;
  icon: IconName;
  tone?: keyof typeof tones;
  href?: string;
}) {
  const body = (
    <>
      <span className={`flex h-11 w-11 items-center justify-center rounded-2xl ${tones[tone]}`}>
        <Icon name={icon} />
      </span>
      <span className="mt-3 block text-3xl leading-none font-extrabold tracking-tight text-brand-950 tabular-nums">
        {value ?? <span className="text-sm font-medium text-ink-600">{unavailable}</span>}
      </span>
      <span className="mt-1 block text-sm text-ink-600">{label}</span>
    </>
  );
  const cls =
    'block h-full rounded-3xl bg-white p-4 ring-1 ring-brand-100/70 shadow-card transition';
  return href ? (
    <Link href={href} className={`${cls} active:scale-[0.98] lg:hover:ring-brand-300`}>
      {body}
    </Link>
  ) : (
    <div className={cls}>{body}</div>
  );
}
