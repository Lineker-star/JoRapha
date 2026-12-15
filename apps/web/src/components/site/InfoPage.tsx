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
}: {
  icon: IconName;
  title: string;
  intro?: string;
  notice?: ReactNode;
  contentsLabel: string;
  sections: InfoSection[];
  children?: ReactNode;
}) {
  return (
    <div className="bg-slate-50">
      <header className="border-b border-slate-200 bg-white">
        <div className="mx-auto max-w-5xl px-4 py-8 sm:py-12">
          <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
            <Icon name={icon} className="h-6 w-6" />
          </span>
          <h1 className="mt-4 text-2xl font-bold tracking-tight text-ink-900 sm:text-3xl">
            {title}
          </h1>
          {intro ? <p className="mt-2 max-w-2xl text-base text-ink-600">{intro}</p> : null}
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
