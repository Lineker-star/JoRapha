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
      className={`rounded-2xl border border-slate-200/80 bg-white p-5 shadow-card sm:p-6 ${className}`}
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
}: {
  title: string;
  intro?: string | undefined;
  eyebrow?: string | undefined;
  icon?: IconName | undefined;
  actions?: ReactNode;
}) {
  return (
    <div className="lg:border-b lg:border-slate-200/70 lg:bg-gradient-to-br lg:from-brand-50 lg:via-white lg:to-white">
      <div className="mx-auto flex max-w-6xl flex-wrap items-end justify-between gap-4 px-4 pt-3 pb-2 sm:pt-6 lg:py-9">
        <div className="flex items-start gap-4">
          {icon ? (
            <span className="hidden h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-brand-200 text-brand-900 shadow-sm sm:flex">
              <Icon name={icon} className="h-6 w-6" />
            </span>
          ) : null}
          <div>
            {eyebrow ? (
              <p className="hidden text-sm font-semibold tracking-wide text-brand-700 uppercase lg:block">
                {eyebrow}
              </p>
            ) : null}
            <h1 className="text-[1.75rem] leading-tight font-bold tracking-tight text-ink-900 lg:text-3xl">
              {title}
            </h1>
            {intro ? (
              <p className="mt-1.5 max-w-2xl text-[15px] text-ink-600 lg:text-base">{intro}</p>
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
    <div className="flex flex-col items-center rounded-2xl border border-dashed border-slate-300 bg-white px-6 py-10 text-center">
      <span className="flex h-12 w-12 items-center justify-center rounded-full bg-brand-50 text-brand-700">
        <Icon name={icon} className="h-6 w-6" />
      </span>
      <p className="mt-4 font-semibold text-ink-900">{title}</p>
      {text ? <p className="mt-1 max-w-md text-sm text-ink-600">{text}</p> : null}
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
