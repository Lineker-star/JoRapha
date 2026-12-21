import type { ReactNode } from 'react';

import { HeaderArt } from '@/components/ui/HeaderArt';
import { Icon, type IconName } from '@/components/ui/Icon';
import { BannerPhoto, type PhotoName } from '@/components/ui/Photo';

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
  photo,
  numbered = false,
  title,
  intro,
  notice,
  contentsLabel,
  sections,
  children,
}: {
  icon: IconName;
  /** A framed photo in place of the drawing, beside the title on wider screens. */
  photo?: PhotoName;
  /** Number the sections (about, help); never on legal texts, where numbers would read as clause numbers. */
  numbered?: boolean;
  title: string;
  intro?: string;
  notice?: ReactNode;
  contentsLabel: string;
  sections: InfoSection[];
  children?: ReactNode;
}) {
  return (
    <div>
      <header className="relative isolate overflow-hidden bg-gradient-to-b from-brand-200 to-brand-50">
        <span aria-hidden="true" className="hero-glow absolute inset-0 -z-10" />
        <span aria-hidden="true" className="hero-grid absolute inset-0 -z-10 hidden sm:block" />
        <div className="mx-auto grid max-w-5xl items-center gap-6 px-4 py-8 sm:grid-cols-[1.3fr_1fr] sm:py-12">
          <div>
            <span className="inline-flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-brand-700 shadow-card">
              <Icon name={icon} className="h-6 w-6" />
            </span>
            <h1 className="mt-4 text-3xl font-extrabold text-brand-950 sm:text-[2.6rem] sm:leading-tight">
              {title}
            </h1>
            {intro ? <p className="mt-2 max-w-2xl text-base text-ink-700">{intro}</p> : null}
          </div>
          {/* Beside the title; not on phones, where it would push the notices down. */}
          {photo ? (
            <BannerPhoto
              name={photo}
              icon={icon}
              priority
              className="relative hidden justify-self-center sm:block"
            />
          ) : (
            <HeaderArt icon={icon} className="relative hidden justify-self-center sm:block" />
          )}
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
                  className="block rounded-lg border-l-2 border-transparent px-2 py-1.5 text-ink-600 hover:border-gold-400 hover:bg-white hover:text-brand-700"
                >
                  {s.title}
                </a>
              </li>
            ))}
          </ul>
        </nav>
        <article className="min-w-0 space-y-4">
          {notice}
          {sections.map((s, i) => (
            <section
              key={s.id}
              id={s.id}
              aria-labelledby={`${s.id}-title`}
              className="group scroll-mt-20 rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card transition hover:-translate-y-0.5 hover:shadow-lift sm:flex sm:gap-4"
            >
              {numbered ? (
                <span
                  aria-hidden="true"
                  className="hidden h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-300 to-brand-400 text-sm font-extrabold text-brand-950 ring-4 ring-gold-100 transition group-hover:ring-gold-300 sm:flex"
                >
                  {i + 1}
                </span>
              ) : null}
              <div className="min-w-0">
                <h2 id={`${s.id}-title`} className="text-lg font-semibold text-ink-900">
                  {s.title}
                </h2>
                <p className="mt-2 leading-relaxed text-ink-700">{s.text}</p>
              </div>
            </section>
          ))}
          {children}
        </article>
      </div>
    </div>
  );
}
