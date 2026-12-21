import type { ReactNode } from 'react';

import { getTranslations } from 'next-intl/server';

import { Icon } from '@/components/ui/Icon';
import { Photo } from '@/components/ui/Photo';

/**
 * Card with a photo beside it on computers, with two facts about the platform (never about the person shown); used by the sign-in, MFA, recovery,
 * password and notification pages.
 */
export async function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  const t = await getTranslations('landing');
  return (
    <section className="mx-auto grid max-w-md gap-10 px-4 py-8 sm:py-12 lg:max-w-5xl lg:grid-cols-2 lg:items-center">
      <div className="relative hidden min-h-[32rem] lg:block">
        <span
          aria-hidden="true"
          className="absolute -top-3 -left-3 h-28 w-28 rounded-full border-[3px] border-dashed border-gold-300"
        />
        <div className="absolute inset-0 overflow-hidden rounded-[2.5rem] bg-brand-100 shadow-lift">
          <Photo name="clinicianPortrait" sizes="(min-width: 1024px) 40vw, 1px" />
          <div className="absolute inset-0 bg-gradient-to-t from-brand-950/40 via-transparent to-transparent" />
        </div>
        <div className="float-slow absolute -right-5 bottom-24 flex items-start gap-3 rounded-2xl bg-white p-3.5 shadow-lift ring-1 ring-brand-100">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-200 text-brand-900">
            <Icon name="history" />
          </span>
          <span>
            <span className="block text-sm font-bold text-brand-950">
              {t('trust.cards.access.title')}
            </span>
            <span className="block text-xs text-ink-600">{t('trust.cards.access.text')}</span>
          </span>
        </div>
        <div className="float-slow float-delay absolute bottom-6 left-6 flex items-center gap-3 rounded-2xl bg-white p-3.5 shadow-lift ring-1 ring-brand-100">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gold-100 text-gold-700">
            <Icon name="shield" />
          </span>
          <span className="text-sm font-bold text-brand-950">{t('trust.consent')}</span>
        </div>
      </div>
      <div className="min-w-0">
        <h1 className="text-3xl font-extrabold text-brand-950 sm:text-4xl">{title}</h1>
        <div className="mt-6 rounded-3xl border border-brand-100 bg-white p-5 shadow-card sm:p-7">
          {children}
        </div>
      </div>
    </section>
  );
}
