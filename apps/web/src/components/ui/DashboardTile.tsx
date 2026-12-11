import type { ReactNode } from 'react';

import { Link } from '@/i18n/navigation';

import { Badge } from './Card';
import { Icon, type IconName } from './Icon';

/** One entry of an area dashboard: a link to a working screen, or a "coming soon" card. */
export function DashboardTile({
  href,
  icon,
  title,
  text,
  soon,
}: {
  href?: string | undefined;
  icon: IconName;
  title: string;
  text: string;
  /** Label shown instead of a link while the screen is not built yet. */
  soon?: string | undefined;
}) {
  const body: ReactNode = (
    <>
      <span
        className={`flex h-11 w-11 items-center justify-center rounded-xl ${
          soon
            ? 'bg-slate-100 text-ink-400'
            : 'bg-brand-50 text-brand-700 group-hover:bg-brand-600 group-hover:text-white'
        } transition-colors`}
      >
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <span className="mt-4 flex items-center gap-2">
        <span className="font-semibold text-ink-900">{title}</span>
        {soon ? <Badge>{soon}</Badge> : null}
      </span>
      <span className="mt-1 block text-sm text-ink-600">{text}</span>
      {soon ? null : (
        <Icon
          name="arrowRight"
          className="absolute top-5 right-5 h-5 w-5 text-ink-400 transition group-hover:translate-x-0.5 group-hover:text-brand-700"
        />
      )}
    </>
  );
  const cls =
    'group relative flex h-full flex-col rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card transition';
  return href && !soon ? (
    <Link
      href={href}
      className={`${cls} hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-lift`}
    >
      {body}
    </Link>
  ) : (
    <div className={`${cls} opacity-80`} aria-disabled="true">
      {body}
    </div>
  );
}
