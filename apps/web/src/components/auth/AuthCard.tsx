import Image from 'next/image';
import type { ReactNode } from 'react';

/** Card with a photo beside it on computers; used by the sign-in, MFA, recovery and password pages. */
export function AuthCard({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="mx-auto grid max-w-md gap-10 px-4 py-8 sm:py-12 lg:max-w-5xl lg:grid-cols-2 lg:items-center">
      <div className="relative hidden h-full min-h-[28rem] lg:block">
        <span
          aria-hidden="true"
          className="absolute -bottom-4 -left-4 h-2/3 w-2/3 rounded-[2.5rem] bg-brand-300"
        />
        <Image
          src="/images/photos/video-patient.webp"
          alt=""
          fill
          sizes="30rem"
          className="rounded-[2rem] object-cover shadow-lift"
        />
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
