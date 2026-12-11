import type { ReactNode } from 'react';

import { Notices } from '@/components/credentialing/Notices';
import { PageHeader } from '@/components/ui/Card';
import type { IconName } from '@/components/ui/Icon';

/** Shared frame of the staff area home pages: title band, unread notices, then a grid of tiles. */
export function AreaHome({
  title,
  intro,
  eyebrow,
  icon,
  children,
}: {
  title: string;
  intro: string;
  eyebrow: string;
  icon: IconName;
  children: ReactNode;
}) {
  return (
    <>
      <PageHeader title={title} intro={intro} eyebrow={eyebrow} icon={icon} />
      <Notices />
      <div className="mx-auto max-w-6xl px-4 py-8">
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{children}</div>
      </div>
    </>
  );
}
