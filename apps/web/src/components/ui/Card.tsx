import Image from 'next/image';
import type { ReactNode } from 'react';

import { Icon, type IconName } from './Icon';

export function Card({
  children,
  className = '',
  as: Tag = 'section',
}: {
  children: ReactNode;
  className?: string;
  as?: 'section' | 'div' | 'article' | 'li';
}) {
  return (
    <Tag
      className={`rounded-3xl border border-brand-100 bg-white p-5 shadow-card sm:p-6 ${className}`}
    >
      {children}
    </Tag>
  );
}

/** Page title block used at the top of every area page. */
export function PageHeader({
  title,
  intro,
  eyebrow,
  icon,
  actions,
  image,
}: {
  title: string;
  intro?: string | undefined;
  eyebrow?: string | undefined;
  icon?: IconName | undefined;
  actions?: ReactNode;
  /** Decorative photo on the right of the banner, on computers only: phones keep the space for the page. */
  image?: string | undefined;
}) {
  return (
    <div className="mx-auto max-w-6xl px-4 pt-3 sm:pt-6">
      <div className="relative isolate flex flex-wrap items-end justify-between gap-4 overflow-hidden pb-2 lg:rounded-3xl lg:border lg:border-brand-100 lg:bg-gradient-to-br lg:from-brand-200 lg:via-brand-100 lg:to-white lg:p-8 lg:shadow-card">
        {image ? (
          <span className="absolute inset-y-0 right-0 -z-10 hidden w-[45%] [mask-image:linear-gradient(to_right,transparent,#000_45%)] lg:block">
            <Image src={image} alt="" fill sizes="32rem" className="object-cover" />
          </span>
        ) : (
          <>
            <span
              aria-hidden="true"
              className="absolute -top-16 -right-10 -z-10 hidden h-48 w-48 rounded-full bg-white/60 lg:block"
            />
            <span
              aria-hidden="true"
              className="absolute -right-4 -bottom-24 -z-10 hidden h-48 w-72 rounded-full bg-brand-200/60 lg:block"
            />
          </>
        )}
        <div className={`flex items-start gap-4 ${image ? 'lg:max-w-[58%]' : ''}`}>
          {icon ? (
            <span className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white text-brand-700 shadow-card ring-1 ring-brand-100 sm:flex">
              <Icon name={icon} className="h-6 w-6" />
            </span>
          ) : null}
          <div>
            {eyebrow ? (
              <p className="hidden items-center gap-2 text-sm font-semibold tracking-wide text-brand-800 uppercase lg:flex">
                <span className="h-0.5 w-6 rounded-full bg-gold-400" aria-hidden="true" />
                {eyebrow}
              </p>
            ) : null}
            <h1 className="text-[1.75rem] leading-tight font-semibold text-brand-950 lg:text-4xl">
              {title}
            </h1>
            {intro ? (
              <p className="mt-1.5 max-w-2xl text-[15px] text-ink-700 lg:text-base">{intro}</p>
            ) : null}
          </div>
        </div>
        {actions ? <div className="flex flex-wrap gap-3">{actions}</div> : null}
      </div>
    </div>
  );
}

const badgeTones = {
  brand: 'bg-brand-50 text-brand-800 ring-brand-200',
  accent: 'bg-accent-50 text-accent-700 ring-accent-100',
  neutral: 'bg-slate-100 text-ink-700 ring-slate-200',
  warning: 'bg-amber-50 text-amber-900 ring-amber-200',
  danger: 'bg-red-50 text-red-800 ring-red-200',
};
export type BadgeTone = keyof typeof badgeTones;

export function Badge({ tone = 'neutral', children }: { tone?: BadgeTone; children: ReactNode }) {
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-semibold ring-1 ring-inset ${badgeTones[tone]}`}
    >
      {children}
    </span>
  );
}

export function EmptyState({
  icon = 'clipboard',
  title,
  text,
  action,
}: {
  icon?: IconName;
  title: string;
  text?: string | undefined;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-3xl border-2 border-dashed border-brand-200 bg-gradient-to-b from-white to-brand-50 px-6 py-10 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-100 text-brand-700 shadow-sm">
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <p className="mt-4 font-semibold text-ink-900">{title}</p>
      {text ? <p className="mt-1 max-w-md text-sm text-ink-600">{text}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
