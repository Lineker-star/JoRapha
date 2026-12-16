import { Link } from '@/i18n/navigation';

import { Icon } from './Icon';

/** Heading of a block on a home page, with an optional "see all" link. */
export function SectionTitle({
  id,
  title,
  href,
  more,
}: {
  id: string;
  title: string;
  href?: string;
  more?: string;
}) {
  return (
    <div className="flex min-h-8 items-center justify-between gap-3">
      <h2 id={id} className="flex items-center gap-2 text-xl font-semibold text-brand-950">
        <span className="h-5 w-1 rounded-full bg-gold-400" aria-hidden="true" />
        {title}
      </h2>
      {href ? (
        <Link
          href={href}
          aria-describedby={id}
          className="-my-2 inline-flex min-h-11 items-center gap-0.5 text-sm font-semibold text-brand-700"
        >
          {more}
          <Icon name="chevronRight" className="h-4 w-4" />
        </Link>
      ) : null}
    </div>
  );
}
