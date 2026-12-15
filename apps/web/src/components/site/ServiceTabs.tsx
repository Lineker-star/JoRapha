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
        className="no-scrollbar -mx-4 flex gap-1 overflow-x-auto px-4 sm:mx-0 sm:px-0"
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
              className={`inline-flex min-h-11 shrink-0 items-center gap-2 rounded-full px-4 text-sm font-semibold transition ${
                selected
                  ? 'bg-white text-ink-900 shadow-card ring-1 ring-brand-200'
                  : 'text-ink-600 hover:bg-white/70 hover:text-ink-900'
              }`}
            >
              <Icon
                name={s.icon}
                className={`h-4 w-4 ${selected ? 'text-brand-600' : 'text-ink-400'}`}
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
        className="mt-4 grid gap-5 rounded-3xl border border-white bg-white/80 p-5 shadow-lift backdrop-blur sm:grid-cols-[1fr_auto] sm:items-center sm:p-6"
      >
        <div>
          <h2 className="text-lg font-bold text-ink-900 sm:text-xl">{t(`${current.key}.title`)}</h2>
          <p className="mt-2 inline-flex rounded-full bg-brand-50 px-3 py-1 text-xs font-bold tracking-wide text-brand-700 uppercase ring-1 ring-brand-100">
            {t(`${current.key}.badge`)}
          </p>
          <p className="mt-3 text-sm leading-relaxed text-ink-600">{t(`${current.key}.text`)}</p>
        </div>
        <Link
          href={current.href}
          className="group inline-flex min-h-14 items-center justify-between gap-3 rounded-full bg-gradient-to-b from-brand-600 to-brand-700 py-2 pr-2 pl-3 font-semibold text-white shadow-glow transition hover:from-brand-700 hover:to-brand-800"
        >
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white/15">
            <Icon name={current.icon} className="h-5 w-5" />
          </span>
          <span className="px-1">{t(`${current.key}.cta`)}</span>
          <span className="flex h-10 w-10 items-center justify-center rounded-full bg-white text-brand-700 transition group-hover:translate-x-0.5">
            <Icon name="arrowRight" className="h-5 w-5" />
          </span>
        </Link>
      </div>
    </div>
  );
}
