'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Icon, type IconName } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';

const SERVICES: {
  key: 'consult' | 'facilities' | 'results' | 'learn';
  icon: IconName;
  href: string;
}[] = [
  { key: 'consult', icon: 'stethoscope', href: '/patient/book' },
  { key: 'facilities', icon: 'mapPin', href: '/directory' },
  { key: 'results', icon: 'flask', href: '/patient/health' },
  { key: 'learn', icon: 'book', href: '/patient/content' },
];

/** The hero's service switcher: one tab per service, a card with what it does and where to go. */
export function ServiceTabs() {
  const t = useTranslations('landing.tabs');
  const [active, setActive] = useState<(typeof SERVICES)[number]['key']>('consult');
  const current = SERVICES.find((s) => s.key === active) ?? SERVICES[0]!;

  return (
    <div>
      <div
        role="tablist"
        aria-label={t('label')}
        className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto border-b border-slate-200 px-4 sm:mx-0 sm:px-0"
      >
        {SERVICES.map((s) => {
          const selected = s.key === active;
          return (
            <button
              key={s.key}
              type="button"
              role="tab"
              id={`service-tab-${s.key}`}
              aria-selected={selected}
              aria-controls="service-panel"
              onClick={() => setActive(s.key)}
              className={`-mb-px inline-flex min-h-12 shrink-0 items-center gap-2 border-b-2 px-4 text-sm font-semibold transition ${
                selected
                  ? 'border-gold-400 text-brand-900'
                  : 'border-transparent text-ink-600 hover:text-brand-800'
              }`}
            >
              <Icon
                name={s.icon}
                className={`h-4 w-4 ${selected ? 'text-brand-700' : 'text-ink-400'}`}
              />
              {t(`${s.key}.tab`)}
            </button>
          );
        })}
      </div>
      <div
        id="service-panel"
        role="tabpanel"
        aria-labelledby={`service-tab-${current.key}`}
        className="grid gap-5 pt-5 sm:grid-cols-[1fr_auto] sm:items-center"
      >
        <div>
          <h2 className="text-xl font-semibold text-brand-950 sm:text-2xl">
            {t(`${current.key}.title`)}
          </h2>
          <p className="mt-2 inline-flex rounded-md bg-gold-50 px-2.5 py-1 text-xs font-bold tracking-wide text-gold-700 uppercase ring-1 ring-gold-100">
            {t(`${current.key}.badge`)}
          </p>
          <p className="mt-3 text-sm leading-relaxed text-ink-600">{t(`${current.key}.text`)}</p>
        </div>
        <Link
          href={current.href}
          className="group inline-flex min-h-14 items-center justify-between gap-3 rounded-xl bg-brand-400 py-2 pr-2 pl-3 font-semibold text-brand-950 transition hover:bg-brand-300"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-white/60 text-brand-900">
            <Icon name={current.icon} className="h-5 w-5" />
          </span>
          <span className="px-1">{t(`${current.key}.cta`)}</span>
          <span className="flex h-10 w-10 items-center justify-center rounded-lg bg-gold-400 text-brand-950 transition group-hover:translate-x-0.5">
            <Icon name="arrowRight" className="h-5 w-5" />
          </span>
        </Link>
      </div>
    </div>
  );
}
