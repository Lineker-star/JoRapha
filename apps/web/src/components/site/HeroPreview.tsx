import { getTranslations } from 'next-intl/server';

import { Icon, type IconName } from '@/components/ui/Icon';

const TILES: { key: 'find' | 'results' | 'medicines'; icon: IconName; tone: string }[] = [
  { key: 'find', icon: 'mapPin', tone: 'bg-brand-100 text-brand-800' },
  { key: 'results', icon: 'flask', tone: 'bg-gold-50 text-gold-700' },
  { key: 'medicines', icon: 'pill', tone: 'bg-brand-100 text-brand-800' },
];

/**
 * The landing hero's picture: our own drawing of the patient app on a phone (no stock photo of staff, owner's
 * direction). Decorative and illustrative only: the request is shown as waiting for the clinician, as the real app
 * does, never as confirmed.
 */
export async function HeroPreview() {
  const t = await getTranslations('landing.preview');
  return (
    <div className="relative mx-auto w-full max-w-[26rem] py-4" aria-hidden="true">
      {/* Soft shapes behind the phone */}
      <div className="absolute top-2 -right-4 h-40 w-40 rounded-full bg-gradient-to-br from-gold-100 to-gold-300 opacity-90 blur-[1px]" />
      <div className="absolute bottom-10 -left-6 h-48 w-48 rounded-full bg-white/70" />
      <div className="absolute top-24 left-4 h-3 w-3 rounded-full bg-gold-400" />
      <div className="absolute right-10 bottom-24 h-2.5 w-2.5 rounded-full bg-brand-400" />

      {/* Phone */}
      <div className="relative mx-auto w-[17.5rem] rounded-[2.6rem] border-[7px] border-white bg-white shadow-lift ring-1 ring-brand-200">
        <div className="overflow-hidden rounded-[2.1rem] bg-brand-50">
          <div className="flex items-center justify-between bg-gradient-to-br from-brand-300 to-brand-200 px-4 pt-5 pb-14 text-brand-950">
            <div>
              <p className="text-[0.7rem] font-semibold text-brand-800">{t('hello')}</p>
              <p className="text-base font-extrabold">{t('name')}</p>
            </div>
            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-white text-brand-800 shadow-card">
              <Icon name="bell" className="h-4 w-4" />
            </span>
          </div>

          <div className="-mt-10 space-y-3 px-3 pb-4">
            {/* Next visit: a request, waiting for the clinician */}
            <div className="rounded-2xl bg-white p-3 shadow-card">
              <p className="text-[0.65rem] font-bold tracking-wide text-brand-700 uppercase">
                {t('nextTitle')}
              </p>
              <div className="mt-2 flex items-center gap-3">
                <span className="flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl bg-gold-50 text-gold-700">
                  <span className="text-[0.6rem] font-bold uppercase">{t('day')}</span>
                  <span className="text-sm leading-none font-extrabold">{t('date')}</span>
                </span>
                <span className="min-w-0">
                  <span className="block truncate text-sm font-bold text-ink-900">
                    {t('visit')}
                  </span>
                  <span className="block truncate text-[0.7rem] text-ink-600">{t('place')}</span>
                </span>
              </div>
              <div className="mt-2.5 flex flex-wrap gap-1.5">
                <span className="inline-flex items-center gap-1 rounded-full bg-gold-50 px-2 py-0.5 text-[0.65rem] font-semibold text-gold-700">
                  <Icon name="clock" className="h-3 w-3" />
                  {t('waiting')}
                </span>
                <span className="inline-flex items-center gap-1 rounded-full bg-brand-100 px-2 py-0.5 text-[0.65rem] font-semibold text-brand-800">
                  <Icon name="badgeCheck" className="h-3 w-3" />
                  {t('verified')}
                </span>
              </div>
            </div>

            {/* Quick tiles */}
            <div className="grid grid-cols-3 gap-2">
              {TILES.map(({ key, icon, tone }) => (
                <div
                  key={key}
                  className="flex flex-col items-center gap-1.5 rounded-2xl bg-white px-1 py-2.5 shadow-card"
                >
                  <span className={`flex h-8 w-8 items-center justify-center rounded-lg ${tone}`}>
                    <Icon name={icon} className="h-4 w-4" />
                  </span>
                  <span className="max-w-full truncate px-0.5 text-[0.6rem] font-semibold text-ink-800">
                    {t(`tiles.${key}`)}
                  </span>
                </div>
              ))}
            </div>

            {/* Record, shared by consent */}
            <div className="flex items-center gap-3 rounded-2xl bg-white p-3 shadow-card">
              <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-lg bg-brand-100 text-brand-800">
                <Icon name="shield" className="h-4 w-4" />
              </span>
              <span className="min-w-0">
                <span className="block text-xs font-bold text-ink-900">{t('recordTitle')}</span>
                <span className="block text-[0.65rem] text-ink-600">{t('recordText')}</span>
              </span>
            </div>

            <p className="flex items-center justify-center gap-1.5 text-[0.65rem] text-ink-600">
              <span className="h-1.5 w-1.5 rounded-full bg-brand-500" />
              {t('synced')}
            </p>
          </div>

          {/* Tab bar */}
          <div className="flex justify-around border-t border-brand-100 bg-white px-2 py-2.5 text-brand-300">
            <Icon name="home" className="h-5 w-5 text-brand-700" />
            <Icon name="mapPin" className="h-5 w-5" />
            <span className="flex h-6 w-6 items-center justify-center rounded-full bg-gold-400 text-white">
              <Icon name="plus" className="h-4 w-4" />
            </span>
            <Icon name="calendar" className="h-5 w-5" />
            <Icon name="user" className="h-5 w-5" />
          </div>
        </div>
      </div>
    </div>
  );
}
