import Image from 'next/image';
import type { ReactNode } from 'react';

import { Icon, type IconName } from '@/components/ui/Icon';

export interface InfoSection {
  id: string;
  title: string;
  text: string;
}

/**
 * A public text page (help, about, terms): a title, an optional notice, a list of sections with a table of contents
 * on wide screens, and an optional footer. Text only, all from i18n keys.
 */
export function InfoPage({
  icon,
  title,
  intro,
  notice,
  contentsLabel,
  sections,
  children,
  image,
}: {
  icon: IconName;
  title: string;
  intro?: string;
  notice?: ReactNode;
  contentsLabel: string;
  sections: InfoSection[];
  children?: ReactNode;
  /** Decorative photo beside the title; not on phones, where it would push the notices down. */
  image?: string;
}) {
  return (
    <div>
      <header className="bg-gradient-to-b from-brand-200 to-brand-50">
        <div
          className={`mx-auto grid max-w-5xl items-center gap-6 px-4 py-8 sm:py-12 ${image ? 'sm:grid-cols-[1.3fr_1fr]' : ''}`}
        >
          <div>
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-brand-700 shadow-card">
              <Icon name={icon} className="h-6 w-6" />
            </span>
            <h1 className="mt-4 text-3xl font-semibold text-brand-950 sm:text-4xl">{title}</h1>
            {intro ? <p className="mt-2 max-w-2xl text-base text-ink-700">{intro}</p> : null}
          </div>
          {image ? (
            <div className="relative hidden aspect-[4/3] overflow-hidden rounded-3xl border-4 border-white shadow-lift sm:block">
              <Image
                src={image}
                alt=""
                fill
                sizes="(min-width: 640px) 24rem, 92vw"
                className="object-cover"
              />
            </div>
          ) : null}
        </div>
      </header>
      <div className="mx-auto grid max-w-5xl gap-8 px-4 py-8 lg:grid-cols-[14rem_1fr]">
        <nav aria-label={contentsLabel} className="hidden lg:block">
          <p className="text-xs font-semibold tracking-wide text-ink-600 uppercase">
            {contentsLabel}
          </p>
          <ul className="sticky top-20 mt-3 space-y-1 text-sm">
            {sections.map((s) => (
              <li key={s.id}>
                <a
                  href={`#${s.id}`}
                  className="block rounded-lg px-2 py-1.5 text-ink-600 hover:bg-white hover:text-brand-700"
                >
                  {s.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <article className="min-w-0 space-y-4">
          {notice}
          {sections.map((s) => (
            <section
              key={s.id}
              id={s.id}
              aria-labelledby={`${s.id}-title`}
              className="scroll-mt-20 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card"
            >
              <h2 id={`${s.id}-title`} className="text-lg font-semibold text-ink-900">
                {s.title}
              </h2>
              <p className="mt-2 leading-relaxed text-ink-700">{s.text}</p>
            </section>
          ))}
          {children}
        </article>
      </div>
    </div>
  );
}
