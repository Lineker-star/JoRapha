import Image from 'next/image';
import { getTranslations } from 'next-intl/server';

import { InstallApp } from '@/components/pwa/InstallApp';
import { InstallButton } from '@/components/pwa/Pwa';
import { HeroScene } from '@/components/site/HeroScene';
import { buttonClass } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Link, redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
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

const QUICK: {
  key: 'find' | 'book' | 'results' | 'medicines' | 'advice' | 'register';
  icon: IconName;
  href: string;
  tone: string;
}[] = [
  { key: 'find', icon: 'mapPin', href: '/directory', tone: 'bg-brand-200 text-brand-900' },
  { key: 'book', icon: 'calendar', href: '/patient/book', tone: 'bg-gold-100 text-gold-700' },
  { key: 'results', icon: 'flask', href: '/patient/health', tone: 'bg-brand-100 text-brand-800' },
  { key: 'medicines', icon: 'pill', href: '/patient/health', tone: 'bg-brand-200 text-brand-900' },
  { key: 'advice', icon: 'book', href: '/patient/content', tone: 'bg-gold-100 text-gold-700' },
  {
    key: 'register',
    icon: 'building',
    href: '/register-facility',
    tone: 'bg-brand-100 text-brand-800',
  },
];

const WAYS: { key: 'visit' | 'remote' | 'record'; image: string; href: string }[] = [
  { key: 'visit', image: '/images/photos/visit.webp', href: '/patient/book' },
  { key: 'remote', image: '/images/photos/video-patient.webp', href: '/patient/book' },
  { key: 'record', image: '/images/photos/records.webp', href: '/patient/health' },
];

export default async function HomePage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const t = await getTranslations();
  const apk = androidApkUrl();
  let signedIn = false;
  try {
    signedIn = (await getAuthState()).signedIn;
  } catch {
    // Supabase not configured: the page for visitors.
  }
  if (signedIn) redirect({ href: '/start', locale });

  return (
    <>
      {/* Hero: what the app does, a photo, the app to install and two facts. */}
      <section className="relative isolate mx-auto max-w-6xl overflow-hidden rounded-b-[2rem] bg-gradient-to-b from-brand-100 to-brand-200 text-brand-950 lg:mt-6 lg:w-[calc(100%-2rem)] lg:rounded-[2rem] lg:bg-gradient-to-br lg:from-brand-200 lg:to-brand-100">
        <div className="grid items-center gap-8 px-5 pt-3 pb-8 sm:px-8 sm:py-10 xl:grid-cols-[1.15fr_1fr] xl:gap-12">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-brand-900 sm:text-sm">
              <span className="h-2 w-2 rounded-full bg-gold-500" aria-hidden="true" />
              {t('landing.hero.eyebrow')}
            </p>
            <h1 className="mt-5 text-[2.35rem] leading-[1.05] font-extrabold sm:text-[3.4rem]">
              {t.rich('landing.hero.title', {
                g: (chunks) => <span className="text-brand-700">{chunks}</span>,
                u: (chunks) => (
                  <span className="mt-3 block text-xl leading-snug font-semibold tracking-normal text-brand-800 sm:text-2xl">
                    {chunks}
                  </span>
                ),
              })}
            </h1>
            <p className="mt-6 max-w-xl text-base text-ink-700 sm:text-lg">{t('landing.lead')}</p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Link href="/sign-up" className={buttonClass('gold')}>
                {t('auth.signUp.title')}
                <Icon name="arrowRight" />
              </Link>
              <Link href="/sign-in" className={buttonClass('light')}>
                {t('auth.header.signIn')}
              </Link>
            </div>
            <div className="browser-only mt-7">
              <InstallApp apk={apk} />
            </div>
            <ul className="mt-8 hidden gap-x-6 gap-y-3 sm:flex sm:flex-wrap">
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
              <Image
                src="/images/photos/consultation.webp"
                alt={t('landing.hero.imageAlt')}
                width={740}
                height={486}
                priority
                sizes="(min-width: 1024px) 34rem, 92vw"
                className="relative aspect-[5/4] w-full rounded-[2rem] object-cover object-[30%_center] shadow-lift"
              />
            </div>
            <div className="relative -mt-6 hidden gap-3 sm:grid sm:grid-cols-2">
              <div className="flex items-start gap-3 rounded-2xl bg-white p-3.5 shadow-lift">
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
              <div className="flex items-start gap-3 rounded-2xl bg-white p-3.5 shadow-lift">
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

      {/* Shortcuts, as on the home screen of a phone app. */}
      <nav aria-label={t('landing.quick.label')} className="mx-auto max-w-6xl px-4 pt-6 sm:pt-8">
        <ul className="grid grid-cols-3 gap-3 rounded-3xl bg-white p-4 shadow-card ring-1 ring-brand-100/70 lg:grid-cols-6">
          {QUICK.map(({ key, icon, href, tone }) => (
            <li key={key} className="min-w-0">
              <Link
                href={href}
                className="flex flex-col items-center gap-2 rounded-2xl py-2 text-center transition active:scale-95 lg:hover:bg-brand-50"
              >
                <span className={`flex h-14 w-14 items-center justify-center rounded-2xl ${tone}`}>
                  <Icon name={icon} className="h-7 w-7" />
                </span>
                <span className="max-w-full text-xs leading-tight font-semibold text-ink-700 sm:text-sm">
                  {t(`landing.quick.${key}`)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </nav>

      {/* Ways to get care, in pictures. */}
      <section className="mx-auto max-w-6xl px-4 pt-8 sm:pt-12" aria-labelledby="ways">
        <h2 id="ways" className="text-2xl font-extrabold text-brand-950 sm:text-3xl">
          {t('landing.ways.title')}
        </h2>
        <ul className="no-scrollbar -mx-4 mt-5 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-3 sm:mx-0 sm:grid sm:grid-cols-3 sm:overflow-visible sm:px-0">
          {WAYS.map(({ key, image, href }) => (
            <li key={key} className="w-[80%] shrink-0 snap-start sm:w-auto">
              <Link
                href={href}
                className="group flex h-full flex-col overflow-hidden rounded-3xl bg-white shadow-card ring-1 ring-brand-100/70 transition hover:-translate-y-1 hover:shadow-lift"
              >
                <span className="relative block aspect-[16/10] overflow-hidden">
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
      <section className="mx-auto max-w-6xl px-4 py-10 sm:py-14" aria-labelledby="trust">
        <div className="grid gap-10 lg:grid-cols-[1fr_1.4fr] lg:gap-16">
          <div>
            <h2
              id="trust"
              className="text-3xl leading-tight font-extrabold text-brand-950 sm:text-4xl"
            >
              {t('landing.trust.title')}
              <span className="block text-brand-700">{t('landing.trust.titleAccent')}</span>
            </h2>
            <p className="mt-5 text-ink-600 sm:text-lg">{t('landing.trust.intro')}</p>
            <div className="mt-8 rounded-3xl bg-brand-200 p-6 text-brand-950">
              <p className="font-extrabold">{t('landing.trust.protectTitle')}</p>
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
          <ul className="grid gap-4 self-start sm:grid-cols-2">
            {TRUST_CARDS.map(({ key, icon }) => (
              <li
                key={key}
                className="rounded-3xl bg-white p-6 shadow-card ring-1 ring-brand-100/70"
              >
                <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gold-100 text-gold-700">
                  <Icon name={icon} className="h-6 w-6" />
                </span>
                <h3 className="mt-4 text-lg font-extrabold text-brand-950">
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
      <section className="hidden py-6 md:block" aria-labelledby="journey">
        <div className="mx-auto max-w-6xl px-4">
          <div className="mx-auto max-w-2xl text-center">
            <h2 id="journey" className="text-3xl font-extrabold text-brand-950 sm:text-4xl">
              {t('landing.journey.title')}
            </h2>
            <p className="mt-4 text-ink-600 sm:text-lg">{t('landing.journey.intro')}</p>
          </div>
          <div className="relative mt-14">
            <ol className="relative grid gap-8 lg:grid-cols-4 lg:gap-6">
              {JOURNEY.map(({ key, icon, href }, i) => (
                <li
                  key={key}
                  className="relative flex gap-4 lg:flex-col lg:items-center lg:text-center"
                >
                  <span className="relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-brand-200 text-lg font-extrabold text-brand-950">
                    {i + 1}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col rounded-3xl bg-white p-6 shadow-card ring-1 ring-brand-100/70 lg:w-full">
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
      <section className="mx-auto hidden max-w-6xl px-4 py-12 md:block" aria-labelledby="features">
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <h2 id="features" className="max-w-xl text-3xl font-extrabold text-brand-950 sm:text-4xl">
            {t('landing.why.title')}
          </h2>
          <p className="max-w-md text-ink-600">{t('landing.why.intro')}</p>
        </div>
        <ul className="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          {FEATURES.map(({ key, icon }) => (
            <li
              key={key}
              className="group rounded-3xl bg-white p-6 shadow-card ring-1 ring-brand-100/70"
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
      <section className="browser-only mx-auto max-w-6xl px-4" aria-labelledby="android-download">
        <div className="relative isolate grid items-center gap-8 overflow-hidden rounded-[2rem] bg-gradient-to-br from-brand-200 to-brand-300 p-6 text-brand-950 sm:p-12 md:grid-cols-[1.4fr_1fr]">
          <div
            aria-hidden="true"
            className="absolute inset-0 -z-10 bg-[radial-gradient(30rem_20rem_at_100%_0%,#fff,transparent_70%)]"
          />
          <div>
            <h2 id="android-download" className="text-3xl font-extrabold sm:text-4xl">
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
                <Link
                  href="/install"
                  className="mt-3 inline-flex min-h-11 items-center gap-1 text-sm font-semibold text-brand-900 underline underline-offset-4"
                >
                  {t('pwa.get.allSteps')}
                  <Icon name="arrowRight" className="h-4 w-4" />
                </Link>
              </>
            ) : null}
          </div>
          <div className="hidden justify-center md:flex" aria-hidden="true">
            <HeroScene className="h-72 w-auto" />
          </div>
        </div>
      </section>

      {/* For professionals */}
      <section className="mx-auto max-w-6xl px-4 pt-10 pb-4 sm:pt-14" aria-labelledby="pros">
        <div className="grid items-center gap-8 md:grid-cols-2 md:gap-12">
          <div className="relative">
            <Image
              src="/images/photos/video-clinician.webp"
              alt={t('areas.clinician.imageAlt')}
              width={686}
              height={447}
              className="relative h-64 w-full rounded-[2rem] object-cover md:h-80"
            />
          </div>
          <div>
            <h2 id="pros" className="text-3xl font-extrabold text-brand-950 sm:text-4xl">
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
    </>
  );
}
