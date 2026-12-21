import type { ReactNode } from 'react';

import { HeaderArt } from './HeaderArt';
import { Icon, type IconName } from './Icon';
import { BannerPhoto, type PhotoName } from './Photo';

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
      className={`rounded-3xl bg-white p-5 shadow-card ring-1 ring-brand-100/70 sm:p-6 ${className}`}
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
  photo,
}: {
  title: string;
  intro?: string | undefined;
  eyebrow?: string | undefined;
  icon?: IconName | undefined;
  actions?: ReactNode;
  /** A framed photo in place of the drawing (computers only); needs an icon and no actions. */
  photo?: PhotoName | undefined;
}) {
  // The drawing sits where action buttons would go, so it only shows on banners without them.
  const art = icon && !actions ? icon : undefined;
  return (
    <div className="lg:mx-auto lg:max-w-6xl lg:px-4 lg:pt-6">
      <div
        className={`relative isolate flex flex-wrap items-end justify-between gap-4 overflow-hidden rounded-b-[2rem] bg-gradient-to-b from-brand-100 to-brand-200 px-5 pt-2 pb-6 sm:px-8 lg:rounded-[2rem] lg:bg-gradient-to-br lg:from-brand-200 lg:to-brand-100 lg:p-9 ${art ? 'lg:min-h-[14rem] lg:items-center' : ''}`}
      >
        <span aria-hidden="true" className="hero-glow absolute inset-0 -z-20" />
        <span aria-hidden="true" className="hero-grid absolute inset-0 -z-20 hidden lg:block" />
        {art && photo ? (
          // Computers only; phones keep the space for the page.
          <BannerPhoto
            name={photo}
            icon={art}
            priority
            className="absolute top-1/2 right-16 -z-10 hidden -translate-y-1/2 lg:block"
          />
        ) : art ? (
          // Our own drawing on computers; phones keep the space for the page.
          <HeaderArt
            icon={art}
            className="absolute top-1/2 right-12 -z-10 hidden -translate-y-1/2 lg:block"
          />
        ) : (
          <span
            aria-hidden="true"
            className="absolute -right-4 -bottom-24 -z-10 hidden h-48 w-72 rounded-full bg-white/30 lg:block"
          />
        )}
        <span
          aria-hidden="true"
          className={`absolute -top-20 -right-14 -z-10 h-52 w-52 rounded-full bg-white/40 ${art ? 'lg:hidden' : ''}`}
        />
        <div className={`flex items-start gap-4 ${art ? 'lg:max-w-[62%]' : ''}`}>
          {icon ? (
            <span className="hidden h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-white text-brand-700 shadow-card ring-1 ring-brand-100 sm:flex">
              <Icon name={icon} className="h-6 w-6" />
            </span>
          ) : null}
          <div>
            {eyebrow ? <p className="eyebrow hidden lg:flex">{eyebrow}</p> : null}
            <h1 className="text-[1.75rem] leading-tight font-extrabold text-brand-950 lg:mt-1 lg:text-[2.6rem]">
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
  heading = false,
}: {
  icon?: IconName;
  title: string;
  /** The page's main heading (a whole-page message such as "not found"). */
  heading?: boolean;
  text?: string | undefined;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center rounded-3xl bg-white px-6 ring-1 ring-brand-100/70 py-10 text-center">
      <span className="flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-100 text-brand-700">
        <Icon name={icon} className="h-6 w-6" />
      </span>
      {heading ? (
        <h1 className="mt-4 text-lg font-semibold text-ink-900">{title}</h1>
      ) : (
        <p className="mt-4 font-semibold text-ink-900">{title}</p>
      )}
      {text ? <p className="mt-1 max-w-md text-sm text-ink-600">{text}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
