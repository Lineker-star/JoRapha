import type { ReactNode } from 'react';

import { HeroPreview } from '@/components/site/HeroPreview';

/**
 * Card with our own drawing of the app beside it on computers (never a stock photo of staff); used by the sign-in,
 * MFA, recovery and password pages.
 */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mx-auto grid max-w-md gap-10 px-4 py-8 sm:py-12 lg:max-w-5xl lg:grid-cols-2 lg:items-center">
      <div className="relative hidden min-h-[28rem] items-center justify-center lg:flex">
        <span
          aria-hidden="true"
          className="absolute inset-6 rounded-[2.5rem] bg-gradient-to-br from-brand-200 to-brand-100"
        />
        <span
          aria-hidden="true"
          className="absolute top-2 right-6 h-24 w-24 rounded-full border-[3px] border-dashed border-gold-300"
        />
        <div className="relative">
          <HeroPreview />
        </div>
      </div>
      <div className="min-w-0">
        <h1 className="text-3xl font-semibold text-brand-950">{title}</h1>
        <div className="mt-6 rounded-3xl border border-brand-100 bg-white p-5 shadow-card sm:p-6">
          {children}
        </div>
      </div>
    </section>
  );
}
