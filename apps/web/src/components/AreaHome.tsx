import type { ReactNode } from 'react';

import { Notices } from '@/components/credentialing/Notices';
import { PageHeader } from '@/components/ui/Card';
import type { IconName } from '@/components/ui/Icon';
import type { PhotoName } from '@/components/ui/Photo';
import { SectionTitle } from '@/components/ui/SectionTitle';

/** Shared frame of the staff home pages: title, unread notices, the numbers of the day, then the tools. */
export function AreaHome({
  title,
  intro,
  eyebrow,
  icon,
  photo,
  overview,
  tools,
  children,
}: {
  title: string;
  intro: string;
  eyebrow: string;
  icon: IconName;
  /** Banner photo on computers; the drawing otherwise. */
  photo?: PhotoName;
  overview?: ReactNode;
  /** Title of the list of tools. */
  tools: string;
  children: ReactNode;
}) {
  return (
    <>
      <PageHeader title={title} intro={intro} eyebrow={eyebrow} icon={icon} photo={photo} />
      <Notices />
      <div className="mx-auto max-w-6xl space-y-7 px-4 py-5 lg:py-8">
        {overview}
        <section aria-labelledby="tools">
          <SectionTitle id="tools" title={tools} />
          <div className="mt-3 grid gap-3 sm:grid-cols-2 lg:grid-cols-3 lg:gap-5">{children}</div>
        </section>
      </div>
    </>
  );
}
