import Image from 'next/image';
import { getTranslations } from 'next-intl/server';

import { InstallApp } from '@/components/pwa/InstallApp';
import { InstallButton } from '@/components/pwa/Pwa';
import { HeroScene } from '@/components/site/HeroScene';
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

const WAYS: { key: 'visit' | 'remote' | 'record'; image: string; href: string }[] = [
  { key: 'visit', image: '/images/photos/visit.webp', href: '/patient/book' },
  { key: 'remote', image: '/images/photos/video-patient.webp', href: '/patient/book' },
  { key: 'record', image: '/images/photos/records.webp', href: '/patient/health' },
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
      {/* Hero: a light sky with clouds and a wave, a photo, the app to install and two facts. */}
      <section className="relative isolate overflow-hidden bg-gradient-to-b from-brand-200 via-brand-100 to-white text-brand-950">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(38rem_26rem_at_88%_0%,#fff,transparent_70%),radial-gradient(40rem_28rem_at_0%_20%,#fff,transparent_70%),radial-gradient(34rem_24rem_at_60%_90%,var(--color-brand-200),transparent_70%)]"
        />
        <svg
          aria-hidden="true"
          viewBox="0 0 1440 420"
          preserveAspectRatio="none"
          className="pointer-events-none absolute inset-x-0 bottom-0 -z-10 h-[60%] w-full"
        >
          <path
            d="M0 190C220 90 420 260 700 200S1180 40 1440 150V420H0Z"
            fill="#fff"
            opacity="0.45"
          />
          <path
            d="M0 280C260 200 460 340 760 280S1220 170 1440 250V420H0Z"
            fill="#fff"
            opacity="0.7"
          />
        </svg>
        <svg
          aria-hidden="true"
          viewBox="0 0 400 120"
          className="drift pointer-events-none absolute top-10 left-[38%] -z-10 hidden w-72 text-white lg:block"
        >
          <path
            fill="currentColor"
            opacity="0.8"
            d="M60 70a30 30 0 0 1 56-15 24 24 0 0 1 40 18 18 18 0 0 1-4 36H66a20 20 0 0 1-6-39Z"
          />
        </svg>
        <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 pt-10 pb-28 sm:pt-14 lg:grid-cols-[1.1fr_1fr] lg:gap-12 lg:pt-16 lg:pb-36">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-2 rounded-lg bg-white/80 px-3 py-1.5 text-xs font-semibold text-brand-900 shadow-sm ring-1 ring-brand-200 sm:text-sm">
              <span className="h-2 w-2 rounded-full bg-gold-500" aria-hidden="true" />
              {t('landing.hero.eyebrow')}
            </p>
            <h1 className="mt-6 text-[2.3rem] leading-[1.1] font-semibold sm:text-6xl">
              {t.rich('landing.hero.title', {
                g: (chunks) => <span className="text-brand-600">{chunks}</span>,
                u: (chunks) => (
                  <span className="mt-3 block text-2xl leading-snug font-normal text-brand-800 italic sm:text-3xl">
                    {chunks}
                  </span>
                ),
              })}
            </h1>
            <p className="mt-6 max-w-xl text-base text-ink-700 sm:text-lg">{t('landing.lead')}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              {signedIn ? (
                <Link href="/start" className={buttonClass('gold')}>
                  {t('landing.openApp')}
                  <Icon name="arrowRight" />
                </Link>
              ) : (
                <>
                  <Link href="/sign-up" className={buttonClass('gold')}>
                    {t('auth.signUp.title')}
                    <Icon name="arrowRight" />
                  </Link>
                  <Link href="/sign-in" className={buttonClass('light')}>
                    {t('auth.header.signIn')}
                  </Link>
                </>
              )}
            </div>
            <div className="mt-7">
              <InstallApp apk={apk} />
            </div>
            <ul className="mt-8 grid grid-cols-2 gap-x-6 gap-y-3 sm:flex sm:flex-wrap">
              {TRUST.map(({ key, icon }) => (
                <li
                  key={key}
                  className="flex items-center gap-2 text-sm font-medium text-brand-900"
                >
                  <Icon name={icon} className="h-4 w-4 shrink-0 text-brand-700" />
                  {t(`landing.trust.${key}`)}
                </li>
              ))}
            </ul>
          </div>
          <div className="relative mx-auto w-full max-w-md lg:max-w-none">
            <div className="relative mx-auto max-w-[34rem]">
              <span
                aria-hidden="true"
                className="absolute -top-4 -right-3 h-2/3 w-2/3 rounded-[2.5rem] bg-gold-300 sm:-right-5"
              />
              <span
                aria-hidden="true"
                className="absolute -bottom-4 -left-3 h-2/3 w-2/3 rounded-[2.5rem] bg-brand-400 sm:-left-5"
              />
              <Image
                src="/images/photos/consultation.webp"
                alt={t('landing.hero.imageAlt')}
                width={740}
                height={486}
                priority
                sizes="(min-width: 1024px) 34rem, 92vw"
                className="relative aspect-[5/4] w-full rounded-[2.25rem] border-4 border-white object-cover object-[30%_center] shadow-lift"
              />
            </div>
            <div className="relative -mt-3 grid gap-3 sm:-mt-6 sm:grid-cols-2">
              <div className="flex items-start gap-3 rounded-xl bg-white/95 p-3 shadow-lift ring-1 ring-brand-100">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-brand-200 text-brand-900">
                  <Icon name="badgeCheck" />
                </span>
                <span>
                  <span className="block text-sm font-bold">{t('landing.hero.verifiedTitle')}</span>
                  <span className="block text-xs text-ink-600">
                    {t('landing.hero.verifiedText')}
                  </span>
                </span>
              </div>
              <div className="flex items-start gap-3 rounded-xl bg-white/95 p-3 shadow-lift ring-1 ring-brand-100">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-lg bg-gold-100 text-gold-700">
                  <Icon name="calendar" />
                </span>
                <span>
                  <span className="block text-sm font-bold">{t('landing.hero.confirmTitle')}</span>
                  <span className="block text-xs text-ink-600">
                    {t('landing.hero.confirmText')}
                  </span>
                </span>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* The services, in a white panel that overlaps the hero. */}
      <div className="relative z-10 mx-auto -mt-16 max-w-6xl px-4 lg:-mt-20">
        <div className="rounded-2xl border-t-4 border-gold-400 bg-white p-4 shadow-lift sm:p-6">
          <ServiceTabs />
        </div>
      </div>

      {/* Ways to get care, in pictures. */}
      <section className="mx-auto max-w-6xl px-4 pt-16 sm:pt-24" aria-labelledby="ways">
        <h2 id="ways" className="max-w-2xl text-3xl font-semibold text-brand-950 sm:text-5xl">
          {t('landing.ways.title')}
        </h2>
        <ul className="mt-8 grid gap-5 md:grid-cols-3">
          {WAYS.map(({ key, image, href }) => (
            <li key={key}>
              <Link
                href={href}
                className="group flex h-full flex-col overflow-hidden rounded-3xl border border-brand-100 bg-white shadow-card transition hover:-translate-y-1 hover:shadow-lift sm:max-md:flex-row"
              >
                <span className="relative block aspect-[16/10] overflow-hidden sm:max-md:aspect-auto sm:max-md:w-2/5 sm:max-md:shrink-0">
                  <Image
                    src={image}
                    alt=""
                    fill
                    sizes="(min-width: 768px) 24rem, 92vw"
                    className="object-cover transition duration-500 group-hover:scale-105"
                  />
                </span>
                <span className="flex flex-1 flex-col p-5 sm:p-6">
                  <span className="text-xl font-bold text-brand-950">
                    {t(`landing.ways.${key}.title`)}
                  </span>
                  <span className="mt-2 text-sm leading-relaxed text-ink-600">
                    {t(`landing.ways.${key}.text`)}
                  </span>
                  <span className="mt-auto inline-flex min-h-11 items-center gap-1 pt-4 text-sm font-semibold text-brand-700">
                    {t(`landing.ways.${key}.cta`)}
                    <Icon name="arrowRight" className="h-4 w-4" />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Trust: facts about how the platform works, never invented numbers. */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:py-24" aria-labelledby="trust">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
          <div>
            <span className="block h-1 w-14 bg-gold-400" aria-hidden="true" />
            <h2
              id="trust"
              className="mt-6 text-3xl leading-tight font-semibold text-brand-950 sm:text-5xl"
            >
              {t('landing.trust.title')}
              <span className="block text-brand-700 italic">{t('landing.trust.titleAccent')}</span>
            </h2>
            <p className="mt-5 text-ink-600 sm:text-lg">{t('landing.trust.intro')}</p>
            <div className="mt-8 rounded-2xl bg-gradient-to-br from-brand-100 to-brand-200 p-6 text-brand-950">
              <p className="text-sm font-semibold tracking-wide text-brand-800 uppercase">
                {t('landing.trust.protectTitle')}
              </p>
              <ul className="mt-4 space-y-4">
                {PROTECT.map(({ key, icon }) => (
                  <li key={key} className="flex items-start gap-3">
                    <Icon name={icon} className="mt-0.5 h-5 w-5 shrink-0 text-brand-700" />
                    <span className="text-sm text-brand-950">
                      {t(`landing.trust.protect.${key}`)}
                    </span>
                  </li>
                ))}
              </ul>
            </div>
          </div>
          <ul className="grid gap-px self-start overflow-hidden rounded-2xl border border-slate-200 bg-slate-200 sm:grid-cols-2">
            {TRUST_CARDS.map(({ key, icon }, i) => (
              <li key={key} className="bg-white p-6 sm:p-8">
                <div className="flex items-center justify-between">
                  <span className="font-display text-4xl font-semibold text-gold-600">
                    {String(i + 1).padStart(2, '0')}
                  </span>
                  <Icon name={icon} className="h-6 w-6 text-brand-700" />
                </div>
                <h3 className="mt-6 text-lg font-bold text-brand-950">
                  {t(`landing.trust.cards.${key}.title`)}
                </h3>
                <p className="mt-2 text-sm leading-relaxed text-ink-600">
                  {t(`landing.trust.cards.${key}.text`)}
                </p>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* The care journey: a numbered timeline. */}
      <section className="bg-surface-muted py-16 sm:py-24" aria-labelledby="journey">
        <div className="mx-auto max-w-6xl px-4">
          <div className="mx-auto max-w-2xl text-center">
            <p className="text-xs font-bold tracking-[0.2em] text-gold-700 uppercase">
              {t('landing.journey.eyebrow')}
            </p>
            <h2 id="journey" className="mt-3 text-3xl font-semibold text-brand-950 sm:text-5xl">
              {t('landing.journey.title')}
            </h2>
            <p className="mt-4 text-ink-600 sm:text-lg">{t('landing.journey.intro')}</p>
          </div>
          <div className="relative mt-14">
            <span
              aria-hidden="true"
              className="absolute top-6 right-[12.5%] left-[12.5%] hidden h-px bg-gradient-to-r from-gold-400 via-brand-300 to-gold-400 lg:block"
            />
            <ol className="relative grid gap-8 lg:grid-cols-4 lg:gap-6">
              {JOURNEY.map(({ key, icon, href }, i) => (
                <li
                  key={key}
                  className="relative flex gap-4 lg:flex-col lg:items-center lg:text-center"
                >
                  <span className="relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full border-2 border-gold-400 bg-brand-200 font-display text-lg font-semibold text-brand-950">
                    {i + 1}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col rounded-2xl bg-white p-6 shadow-card lg:w-full">
                    <Icon name={icon} className="h-6 w-6 text-brand-700 lg:mx-auto" />
                    <h3 className="mt-3 text-xl font-bold text-brand-950">
                      {t(`landing.journey.steps.${key}.title`)}
                    </h3>
                    <p className="mt-2 text-sm leading-relaxed text-ink-600">
                      {t(`landing.journey.steps.${key}.text`)}
                    </p>
                    <ul className="mt-4 space-y-2 text-left">
                      {(['point1', 'point2'] as const).map((point) => (
                        <li key={point} className="flex items-start gap-2 text-sm text-ink-700">
                          <Icon name="check" className="mt-0.5 h-4 w-4 shrink-0 text-gold-600" />
                          {t(`landing.journey.steps.${key}.${point}`)}
                        </li>
                      ))}
                    </ul>
                    <Link
                      href={href}
                      className="mt-auto inline-flex min-h-11 items-center gap-1 pt-5 text-sm font-semibold text-brand-700 hover:text-brand-900 lg:justify-center"
                    >
                      {t(`landing.journey.steps.${key}.cta`)}
                      <Icon name="arrowRight" className="h-4 w-4" />
                    </Link>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </div>
      </section>

      {/* Why choose: the features in a ruled grid. */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:py-24" aria-labelledby="features">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <h2 id="features" className="max-w-xl text-3xl font-semibold text-brand-950 sm:text-5xl">
            {t('landing.why.title')}
          </h2>
          <p className="max-w-md text-ink-600">{t('landing.why.intro')}</p>
        </div>
        <ul className="mt-12 grid border-t border-slate-200 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ key, icon }) => (
            <li
              key={key}
              className="group border-b border-slate-200 py-8 sm:px-6 sm:odd:border-r lg:border-r lg:odd:border-r lg:[&:nth-child(3n)]:border-r-0"
            >
              <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-brand-100 text-brand-700 transition group-hover:bg-brand-300 group-hover:text-brand-950">
                <Icon name={icon} className="h-6 w-6" />
              </span>
              <h3 className="mt-5 text-lg font-bold text-brand-950">
                {t(`landing.features.${key}.title`)}
              </h3>
              <p className="mt-2 text-sm leading-relaxed text-ink-600">
                {t(`landing.features.${key}.text`)}
              </p>
            </li>
          ))}
        </ul>
      </section>

      {/* App download / install */}
      <section className="mx-auto max-w-6xl px-4" aria-labelledby="android-download">
        <div className="relative isolate grid items-center gap-8 overflow-hidden rounded-3xl bg-gradient-to-br from-brand-200 to-brand-300 p-6 text-brand-950 sm:p-12 md:grid-cols-[1.4fr_1fr]">
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-[radial-gradient(30rem_20rem_at_100%_0%,#fff,transparent_70%)]"
          />
          <div>
            <span className="block h-1 w-12 bg-gold-400" aria-hidden="true" />
            <h2 id="android-download" className="mt-5 text-3xl font-semibold sm:text-4xl">
              {apk ? t('home.download.title') : t('landing.app.title')}
            </h2>
            <p className="mt-3 text-brand-950">
              {apk ? t('home.download.intro') : t('landing.app.text')}
            </p>
            <div className="mt-6 flex flex-wrap items-center gap-3">
              {apk ? (
                <a href={apk} className={buttonClass('gold')} data-testid="android-download">
                  <Icon name="download" />
                  {t('home.download.button')}
                </a>
              ) : null}
              <InstallButton />
            </div>
            {apk ? (
              <>
                <p className="mt-4 text-sm text-brand-950">{t('home.download.steps')}</p>
                <p className="mt-1 text-sm text-brand-950">{t('home.download.ios')}</p>
              </>
            ) : null}
          </div>
          <div className="hidden justify-center md:flex" aria-hidden="true">
            <HeroScene className="h-72 w-auto" />
          </div>
        </div>
      </section>

      {/* For professionals */}
      <section className="mx-auto max-w-6xl px-4 pt-16 sm:pt-24" aria-labelledby="pros">
        <div className="grid items-center gap-8 md:grid-cols-2 md:gap-12">
          <div className="relative">
            <div
              aria-hidden="true"
              className="absolute -right-3 -bottom-3 h-full w-full rounded-2xl border-2 border-gold-400"
            />
            <Image
              src="/images/photos/video-clinician.webp"
              alt={t('areas.clinician.imageAlt')}
              width={686}
              height={447}
              className="relative h-64 w-full rounded-2xl object-cover md:h-80"
            />
          </div>
          <div>
            <h2 id="pros" className="text-3xl font-semibold text-brand-950 sm:text-4xl">
              {t('landing.pros.title')}
            </h2>
            <p className="mt-4 text-ink-600 sm:text-lg">{t('landing.pros.text')}</p>
            <div className="mt-6 flex flex-wrap gap-3">
              <Link href="/apply" className={buttonClass('primary')}>
                <Icon name="stethoscope" />
                {t('credentialing.apply.title')}
              </Link>
              <Link href="/register-facility" className={buttonClass('gold')}>
                <Icon name="building" />
                {t('register.title')}
              </Link>
              <Link href="/sign-in" className={buttonClass('secondary')}>
                {t('landing.pros.signIn')}
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* Areas */}
      <section className="mx-auto max-w-6xl px-4 py-16 sm:py-24" aria-labelledby="areas">
        <h2 id="areas" className="text-2xl font-semibold text-brand-950 sm:text-3xl">
          {t('landing.areas')}
        </h2>
        <ul className="no-scrollbar -mx-4 mt-6 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-4 sm:mx-0 sm:grid sm:grid-cols-2 sm:gap-5 sm:overflow-visible sm:px-0 lg:grid-cols-4">
          {areas.map(({ id, icon, image }) => (
            <li key={id} className="w-64 shrink-0 snap-start sm:w-auto">
              <Link
                href={areaHref(id)}
                className="group block h-full overflow-hidden rounded-2xl border border-slate-200 bg-white transition hover:-translate-y-0.5 hover:border-gold-400 hover:shadow-lift"
              >
                <span className="relative block h-36">
                  <Image
                    src={image}
                    alt=""
                    fill
                    sizes="(min-width: 1024px) 18rem, (min-width: 640px) 50vw, 16rem"
                    className="object-cover"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute -bottom-5 left-4 flex h-11 w-11 items-center justify-center rounded-xl bg-white text-brand-700 shadow-card"
                  >
                    <Icon name={icon} className="h-6 w-6" />
                  </span>
                </span>
                <div className="border-t-2 border-gold-400 p-4 pt-7">
                  <h3 className="flex items-center justify-between font-semibold text-brand-950 group-hover:text-brand-700">
                    {t(`areas.${id}.title`)}
                    <Icon name="chevronRight" className="h-4 w-4 text-gold-600" />
                  </h3>
                  <p className="mt-1 text-sm text-ink-600">{t(`areas.${id}.description`)}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
      </section>
      {/* Floating help: opens the help page. */}
      <Link
        href="/help"
        className="fixed right-4 bottom-[max(1rem,env(safe-area-inset-bottom))] z-20 inline-flex min-h-12 min-w-12 items-center justify-center gap-2 rounded-xl border-2 border-white bg-gold-400 px-3 font-semibold text-brand-950 shadow-lift transition hover:-translate-y-0.5 sm:px-5 print:hidden"
      >
        <Icon name="message" className="h-5 w-5" />
        <span className="sr-only sm:not-sr-only">{t('landing.help')}</span>
      </Link>
    </>
  );
}
