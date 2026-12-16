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
        className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
          soon
            ? 'bg-slate-100 text-ink-400'
            : 'bg-gradient-to-br from-brand-100 to-brand-200 text-brand-800 group-hover:from-brand-300 group-hover:to-brand-400 group-hover:text-brand-950'
        } transition-colors`}
      >
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <span className="min-w-0 flex-1 sm:mt-4">
        <span className="flex items-center gap-2">
          <span className="font-semibold text-ink-900">{title}</span>
          {soon ? <Badge>{soon}</Badge> : null}
        </span>
        <span className="mt-0.5 block text-sm text-ink-600 sm:mt-1">{text}</span>
      </span>
      {soon ? null : (
        <Icon
          name="chevronRight"
          className="h-5 w-5 shrink-0 text-ink-400 sm:absolute sm:top-5 sm:right-5 transition group-hover:translate-x-0.5 group-hover:text-brand-700"
        />
      )}
    </>
  );
  const cls =
    'group relative flex h-full items-center gap-4 overflow-hidden rounded-3xl border border-brand-100 bg-white p-4 shadow-card transition active:scale-[0.99] sm:flex-col sm:items-stretch sm:gap-0 sm:p-5';
  return href && !soon ? (
    <Link
      href={href}
      className={`${cls} hover:-translate-y-1 hover:border-brand-300 hover:shadow-lift`}
    >
      {body}
    </Link>
  ) : (
    <div className={`${cls} opacity-80`} aria-disabled="true">
      {body}
    </div>
  );
}
