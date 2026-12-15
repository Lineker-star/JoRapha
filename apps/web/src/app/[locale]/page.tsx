import Image from 'next/image';
import { getTranslations } from 'next-intl/server';

import { InstallButton } from '@/components/pwa/Pwa';
import { ServiceTabs } from '@/components/site/ServiceTabs';
import { buttonClass } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { areaHref, areas } from '@/lib/areas';
import { getAuthState } from '@/lib/auth/session';
import { androidApkUrl } from '@/lib/downloads';

const TRUST: { key: 'verified' | 'offline' | 'consent' | 'bilingual'; icon: IconName }[] = [
  { key: 'verified', icon: 'badgeCheck' },
  { key: 'offline', icon: 'offline' },
  { key: 'consent', icon: 'shield' },
  { key: 'bilingual', icon: 'globe' },
];

const TRUST_CARDS: { key: 'licence' | 'access' | 'offline' | 'prices'; icon: IconName }[] = [
  { key: 'licence', icon: 'badgeCheck' },
  { key: 'access', icon: 'history' },
  { key: 'offline', icon: 'offline' },
  { key: 'prices', icon: 'wallet' },
];

const PROTECT: { key: 'team' | 'log' | 'mfa' | 'emergency'; icon: IconName }[] = [
  { key: 'team', icon: 'users' },
  { key: 'log', icon: 'clipboard' },
  { key: 'mfa', icon: 'lock' },
  { key: 'emergency', icon: 'shield' },
];

const JOURNEY: { key: 'find' | 'book' | 'consult' | 'follow'; icon: IconName; href: string }[] = [
  { key: 'find', icon: 'mapPin', href: '/directory' },
  { key: 'book', icon: 'calendar', href: '/patient/book' },
  { key: 'consult', icon: 'video', href: '/patient/appointments' },
  { key: 'follow', icon: 'file', href: '/patient/health' },
];

const FEATURES: {
  key: 'book' | 'directory' | 'record' | 'family' | 'history' | 'community';
  icon: IconName;
}[] = [
  { key: 'book', icon: 'calendar' },
  { key: 'directory', icon: 'mapPin' },
  { key: 'record', icon: 'file' },
  { key: 'family', icon: 'users' },
  { key: 'history', icon: 'history' },
  { key: 'community', icon: 'heart' },
];

export default async function HomePage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations();
  const apk = androidApkUrl();
  let signedIn = false;
  try {
    signedIn = (await getAuthState()).signedIn;
  } catch {
    // Supabase not configured: show the signed-out buttons.
  }

  return (
    <>
      {/* Hero: soft green light, the headline, the service switcher and a photo with two facts. */}
      <section className="relative isolate overflow-hidden bg-white">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(40rem_28rem_at_10%_10%,var(--color-brand-100),transparent_70%),radial-gradient(36rem_30rem_at_85%_70%,var(--color-gold-50),transparent_70%)]"
        />
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 pt-8 pb-12 sm:pt-14 lg:grid-cols-[1.15fr_1fr] lg:gap-12 lg:pt-20 lg:pb-20">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-2 rounded-full bg-brand-50 px-3 py-1 text-xs font-semibold text-brand-800 ring-1 ring-brand-200 sm:text-sm">
              <span className="h-2 w-2 rounded-full bg-brand-500" aria-hidden="true" />
              {t('landing.hero.eyebrow')}
            </p>
            <h1 className="mt-5 text-[2rem] leading-[1.15] font-bold tracking-tight text-ink-900 sm:text-5xl">
              {t.rich('landing.hero.title', {
                g: (chunks) => <span className="text-brand-600">{chunks}</span>,
                u: (chunks) => (
                  <span className="mt-1 block text-gold-600 underline decoration-brand-500 decoration-[3px] underline-offset-[10px]">
                    {chunks}
                  </span>
                ),
              })}
            </h1>
            <p className="mt-6 max-w-xl text-base text-ink-600 sm:text-lg">{t('landing.lead')}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              {signedIn ? (
                <Link href="/start" className={buttonClass('dark')}>
                  {t('landing.openApp')}
                  <Icon name="arrowRight" />
                </Link>
              ) : (
                <>
                  <Link href="/sign-up" className={buttonClass('dark')}>
                    {t('auth.signUp.title')}
                    <Icon name="arrowRight" />
                  </Link>
                  <Link href="/sign-in" className={buttonClass('secondary')}>
                    {t('auth.header.signIn')}
                  </Link>
                </>
              )}
            </div>
            <div className="mt-8">
              <ServiceTabs />
            </div>
          </div>
          <div className="relative mx-auto w-full max-w-md lg:max-w-none">
            <div
              className="absolute -inset-4 -z-10 rounded-[2.5rem] bg-gradient-to-br from-brand-100 via-white to-gold-50"
              aria-hidden="true"
            />
            <Image
              src="/images/consultation.webp"
              alt={t('landing.hero.photoAlt')}
              width={1600}
              height={1000}
              priority
              sizes="(min-width: 1024px) 40vw, 90vw"
              className="aspect-[4/5] w-full rounded-[2rem] object-cover object-[38%_center] shadow-lift sm:aspect-[5/4] lg:aspect-[4/5]"
            />
            <div className="absolute top-5 -left-2 flex max-w-[15rem] items-start gap-3 rounded-2xl bg-white/95 p-3 shadow-lift ring-1 ring-slate-100 sm:-left-6">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
                <Icon name="badgeCheck" />
              </span>
              <span>
                <span className="block text-sm font-bold text-ink-900">
                  {t('landing.hero.verifiedTitle')}
                </span>
                <span className="block text-xs text-ink-600">{t('landing.hero.verifiedText')}</span>
              </span>
            </div>
            <div className="absolute -right-2 bottom-6 flex max-w-[15rem] items-start gap-3 rounded-2xl bg-white/95 p-3 shadow-lift ring-1 ring-slate-100 sm:-right-6">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-gold-50 text-gold-700">
                <Icon name="calendar" />
              </span>
              <span>
                <span className="block text-sm font-bold text-ink-900">
                  {t('landing.hero.confirmTitle')}
                </span>
                <span className="block text-xs text-ink-600">{t('landing.hero.confirmText')}</span>
              </span>
            </div>
          </div>
        </div>
      </section>

      {/* Trust: facts about how the platform works, never invented numbers. */}
      <section className="bg-surface-muted py-14 sm:py-20" aria-labelledby="trust">
        <div className="mx-auto max-w-6xl px-4">
          <div className="mx-auto max-w-3xl text-center">
            <h2 id="trust" className="text-3xl font-bold tracking-tight text-ink-900 sm:text-5xl">
              {t('landing.trust.title')}
              <span className="block text-brand-600">{t('landing.trust.titleGreen')}</span>
            </h2>
            <p className="mt-4 text-ink-600 sm:text-lg">{t('landing.trust.intro')}</p>
          </div>
          <div className="mt-10 grid gap-5 lg:grid-cols-[1.5fr_1fr]">
            <ul className="grid gap-4 sm:grid-cols-2">
              {TRUST_CARDS.map(({ key, icon }) => (
                <li
                  key={key}
                  className="rounded-3xl border border-slate-200/70 bg-white p-6 shadow-card"
                >
                  <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-50 text-brand-700">
                    <Icon name={icon} className="h-6 w-6" />
                  </span>
                  <h3 className="mt-4 text-lg font-bold text-ink-900">
                    {t(`landing.trust.cards.${key}.title`)}
                  </h3>
                  <p className="mt-1 text-sm text-ink-600">
                    {t(`landing.trust.cards.${key}.text`)}
                  </p>
                </li>
              ))}
            </ul>
            <div className="rounded-3xl border border-slate-200/70 bg-white p-6 shadow-card">
              <p className="flex items-center gap-2 text-sm font-bold text-ink-900">
                <span className="h-2.5 w-2.5 rounded-full bg-brand-500" aria-hidden="true" />
                {t('landing.trust.protectTitle')}
              </p>
              <ul className="mt-4 divide-y divide-slate-100">
                {PROTECT.map(({ key, icon }) => (
                  <li key={key} className="flex items-start gap-3 py-3">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700">
                      <Icon name={icon} className="h-4 w-4" />
                    </span>
                    <span className="text-sm text-ink-700">
                      {t(`landing.trust.protect.${key}`)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <ul className="mt-6 flex flex-wrap justify-center gap-2">
            {TRUST.map(({ key, icon }) => (
              <li
                key={key}
                className="inline-flex items-center gap-2 rounded-full border border-slate-200 bg-white px-4 py-2 text-sm font-medium text-ink-700"
              >
                <Icon name={icon} className="h-4 w-4 text-brand-600" />
                {t(`landing.trust.${key}`)}
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* The care journey in four numbered steps. */}
      <section className="mx-auto max-w-6xl px-4 py-14 sm:py-20" aria-labelledby="journey">
        <div className="max-w-2xl">
          <p className="text-xs font-bold tracking-[0.2em] text-brand-700 uppercase">
            {t('landing.journey.eyebrow')}
          </p>
          <h2
            id="journey"
            className="mt-3 text-3xl font-bold tracking-tight text-ink-900 sm:text-4xl"
          >
            {t('landing.journey.title')}
          </h2>
          <p className="mt-3 text-ink-600 sm:text-lg">{t('landing.journey.intro')}</p>
        </div>
        <ol className="mt-10 grid gap-5 md:grid-cols-2 lg:grid-cols-4">
          {JOURNEY.map(({ key, icon, href }, i) => (
            <li
              key={key}
              className="group flex flex-col rounded-3xl border border-slate-200/70 bg-white p-6 shadow-card transition hover:-translate-y-1 hover:shadow-lift"
            >
              <div className="flex items-center justify-between">
                <span className="text-3xl font-bold text-brand-100 transition group-hover:text-brand-200">
                  {String(i + 1).padStart(2, '0')}
                </span>
                <span className="flex h-11 w-11 items-center justify-center rounded-2xl bg-gradient-to-b from-brand-500 to-brand-700 text-white shadow-glow">
                  <Icon name={icon} className="h-5 w-5" />
                </span>
              </div>
              <h3 className="mt-5 text-xl font-bold text-ink-900">
                {t(`landing.journey.steps.${key}.title`)}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-600">
                {t(`landing.journey.steps.${key}.text`)}
              </p>
              <ul className="mt-4 space-y-2">
                {(['point1', 'point2'] as const).map((point) => (
                  <li key={point} className="flex items-start gap-2 text-sm text-ink-700">
                    <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-brand-600" />
                    {t(`landing.journey.steps.${key}.${point}`)}
                  </li>
                ))}
              </ul>
              <Link
                href={href}
                className="mt-auto inline-flex min-h-11 items-center gap-1 pt-5 text-sm font-semibold text-brand-700 hover:text-brand-800"
              >
                {t(`landing.journey.steps.${key}.cta`)}
                <Icon name="arrowRight" className="h-4 w-4" />
              </Link>
            </li>
          ))}
        </ol>
      </section>

      {/* Why choose: the features, numbered. */}
      <section className="bg-surface-muted py-14 sm:py-20" aria-labelledby="features">
        <div className="mx-auto max-w-6xl px-4">
          <div className="mx-auto max-w-2xl text-center">
            <h2
              id="features"
              className="text-3xl font-bold tracking-tight text-ink-900 sm:text-4xl"
            >
              {t('landing.why.title')}
            </h2>
            <p className="mt-3 text-ink-600">{t('landing.why.intro')}</p>
          </div>
          <ul className="mt-10 grid gap-5 sm:grid-cols-2 lg:grid-cols-3">
            {FEATURES.map(({ key, icon }, i) => (
              <li
                key={key}
                className="rounded-3xl border border-slate-200/70 bg-white p-6 shadow-card transition hover:-translate-y-0.5 hover:shadow-lift"
              >
                <div className="flex items-center gap-3">
                  <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-ink-900 text-sm font-bold text-white">
                    {i + 1}
                  </span>
                  <Icon name={icon} className="h-5 w-5 text-brand-600" />
                </div>
                <h3 className="mt-5 text-lg font-bold text-ink-900">
                  {t(`landing.features.${key}.title`)}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-600">
                  {t(`landing.features.${key}.text`)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* App download / install */}
      <section className="mx-auto max-w-6xl px-4 pt-16" aria-labelledby="android-download">
        <div className="grid items-center gap-8 overflow-hidden rounded-3xl bg-gradient-to-r from-brand-600 via-brand-600 to-brand-400 p-6 text-white sm:p-10 md:grid-cols-[1.4fr_1fr]">
          <div>
            <h2 id="android-download" className="text-2xl font-bold tracking-tight sm:text-3xl">
              {apk ? t('home.download.title') : t('landing.app.title')}
            </h2>
            <p className="mt-3 text-brand-100">
              {apk ? t('home.download.intro') : t('landing.app.text')}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              {apk ? (
                <a href={apk} className={buttonClass('light')} data-testid="android-download">
                  <Icon name="download" />
                  {t('home.download.button')}
                </a>
              ) : null}
              <InstallButton />
            </div>
            {apk ? (
              <>
                <p className="mt-4 text-sm text-brand-100">{t('home.download.steps')}</p>
                <p className="mt-1 text-sm text-brand-100">{t('home.download.ios')}</p>
              </>
            ) : null}
          </div>
          <div className="hidden justify-center md:flex" aria-hidden="true">
            <div className="relative h-64 w-36 rounded-[2rem] border-4 border-white/30 bg-white/10 p-3 shadow-lift">
              <div className="h-full rounded-[1.4rem] bg-white/90 p-3">
                <div className="h-3 w-16 rounded-full bg-brand-200" />
                <div className="mt-3 h-14 rounded-xl bg-brand-100" />
                <div className="mt-2 h-8 rounded-lg bg-slate-100" />
                <div className="mt-2 h-8 rounded-lg bg-slate-100" />
                <div className="mt-2 h-8 rounded-lg bg-accent-100" />
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* For professionals */}
      <section className="mx-auto max-w-6xl px-4 pt-16" aria-labelledby="pros">
        <div className="grid overflow-hidden rounded-3xl border border-slate-200 bg-white shadow-card md:grid-cols-2">
          <Image
            src="/images/area-clinician.webp"
            alt={t('areas.clinician.imageAlt')}
            width={900}
            height={600}
            className="h-56 w-full object-cover md:h-full"
          />
          <div className="p-6 sm:p-10">
            <h2 id="pros" className="text-2xl font-bold tracking-tight">
              {t('landing.pros.title')}
            </h2>
            <p className="mt-3 text-ink-600">{t('landing.pros.text')}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/apply" className={buttonClass('primary')}>
                <Icon name="stethoscope" />
                {t('credentialing.apply.title')}
              </Link>
              <Link href="/sign-in" className={buttonClass('secondary')}>
                {t('landing.pros.signIn')}
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Areas */}
      <section className="mx-auto max-w-6xl px-4 py-16" aria-labelledby="areas">
        <h2 id="areas" className="text-xl font-bold tracking-tight">
          {t('landing.areas')}
        </h2>
        <ul className="no-scrollbar -mx-4 mt-5 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:px-0 lg:grid-cols-4">
          {areas.map(({ id, image }) => (
            <li key={id} className="w-64 shrink-0 snap-start sm:w-auto">
              <Link
                href={areaHref(id)}
                className="group block h-full overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card transition hover:-translate-y-0.5 hover:border-brand-300 hover:shadow-lift"
              >
                <Image
                  src={image}
                  alt={t(`areas.${id}.imageAlt`)}
                  width={600}
                  height={400}
                  className="h-36 w-full object-cover"
                />
                <div className="p-4">
                  <h3 className="flex items-center justify-between font-semibold group-hover:text-brand-700">
                    {t(`areas.${id}.title`)}
                    <Icon name="chevronRight" className="h-4 w-4 text-ink-400" />
                  </h3>
                  <p className="mt-1 text-sm text-ink-600">{t(`areas.${id}.description`)}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      {/* Floating help, like a chat button: opens the help page. */}
      <Link
        href="/help"
        className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-full bg-gradient-to-b from-brand-600 to-brand-700 px-3 font-semibold sm:px-5 text-white shadow-glow transition hover:-translate-y-0.5 print:hidden"
      >
        <Icon name="message" className="h-5 w-5" />
        <span className="sr-only sm:not-sr-only">{t('landing.help')}</span>
      </Link>
    </>
  );
}
