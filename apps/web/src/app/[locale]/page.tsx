import { getTranslations } from 'next-intl/server';

import { InstallApp } from '@/components/pwa/InstallApp';
import { InstallButton } from '@/components/pwa/Pwa';
import { HeroPreview } from '@/components/site/HeroPreview';
import { HeroScene } from '@/components/site/HeroScene';
import { buttonClass } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { Photo, type PhotoName } from '@/components/ui/Photo';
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

const WAYS: {
  key: 'visit' | 'remote' | 'record';
  icon: IconName;
  photo: PhotoName;
  href: string;
}[] = [
  { key: 'visit', icon: 'stethoscope', photo: 'clinicTalk', href: '/patient/book' },
  { key: 'remote', icon: 'video', photo: 'remoteVisit', href: '/patient/book' },
  { key: 'record', icon: 'file', photo: 'recordsReview', href: '/patient/health' },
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
      {/* Hero: what the app does, a drawing of the app, the app to install and two facts. */}
      <section className="relative isolate mx-auto max-w-6xl overflow-hidden rounded-b-[2rem] bg-gradient-to-b from-brand-100 to-brand-200 text-brand-950 lg:mt-6 lg:w-[calc(100%-2rem)] lg:rounded-[2rem] lg:bg-gradient-to-br lg:from-brand-200 lg:via-brand-100 lg:to-white">
        <div aria-hidden="true" className="hero-glow absolute inset-0 -z-10" />
        <div aria-hidden="true" className="hero-grid absolute inset-0 -z-10" />
        <div className="grid items-center gap-8 px-5 pt-3 pb-8 sm:px-8 sm:py-10 xl:grid-cols-[1.15fr_1fr] xl:gap-12">
          <div className="min-w-0">
            <p className="inline-flex items-center gap-2 rounded-full bg-white px-3.5 py-1.5 text-xs font-bold text-brand-900 sm:text-sm">
              <span className="relative flex h-2 w-2" aria-hidden="true">
                <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-gold-400 opacity-75 motion-reduce:hidden" />
                <span className="relative inline-flex h-2 w-2 rounded-full bg-gold-500" />
              </span>
              {t('landing.hero.eyebrow')}
            </p>
            <h1 className="mt-5 text-[2.35rem] leading-[1.05] font-extrabold sm:text-[3.4rem]">
              {t.rich('landing.hero.title', {
                g: (chunks) => <span className="text-gradient">{chunks}</span>,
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
            <HeroPreview />
            <div className="relative -mt-6 hidden gap-3 sm:grid sm:grid-cols-2">
              <div className="float-slow flex items-start gap-3 rounded-2xl bg-white p-3.5 shadow-lift">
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
              <div className="float-slow float-delay flex items-start gap-3 rounded-2xl bg-white p-3.5 shadow-lift">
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
                className="group flex flex-col items-center gap-2 rounded-2xl py-2 text-center transition active:scale-95 lg:hover:bg-brand-50"
              >
                <span
                  className={`flex h-14 w-14 items-center justify-center rounded-2xl transition duration-300 lg:group-hover:-translate-y-1 lg:group-hover:rotate-[-4deg] ${tone}`}
                >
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

      {/* Ways to get care, in photos. */}
      <section className="reveal mx-auto max-w-6xl px-4 pt-10 sm:pt-14" aria-labelledby="ways">
        <p className="eyebrow">{t('landing.journey.eyebrow')}</p>
        <h2 id="ways" className="mt-2 text-2xl font-extrabold text-brand-950 sm:text-4xl">
          {t('landing.ways.title')}
        </h2>
        <ul className="no-scrollbar -mx-4 mt-6 flex snap-x snap-mandatory scroll-px-4 gap-4 overflow-x-auto px-4 pb-3 sm:mx-0 sm:grid sm:grid-cols-3 sm:gap-6 sm:overflow-visible sm:px-0">
          {WAYS.map(({ key, icon, photo, href }) => (
            <li key={key} className="w-[82%] shrink-0 snap-start sm:w-auto">
              <Link
                href={href}
                className="group flex h-full flex-col overflow-hidden rounded-[1.75rem] bg-white shadow-card ring-1 ring-brand-100/70 transition duration-300 hover:-translate-y-1.5 hover:shadow-lift"
              >
                <span className="relative block aspect-[4/3] overflow-hidden bg-brand-100">
                  <Photo
                    name={photo}
                    sizes="(min-width: 640px) 33vw, 82vw"
                    className="transition duration-700 group-hover:scale-105"
                  />
                  <span
                    aria-hidden="true"
                    className="absolute inset-x-0 bottom-0 h-1/2 bg-gradient-to-t from-brand-950/45 to-transparent"
                  />
                  <span className="absolute bottom-4 left-4 flex h-12 w-12 items-center justify-center rounded-2xl bg-white text-brand-700 shadow-lift ring-4 ring-white/40">
                    <Icon name={icon} className="h-6 w-6" />
                  </span>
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
                    <Icon
                      name="arrowRight"
                      className="h-4 w-4 transition group-hover:translate-x-1"
                    />
                  </span>
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      {/* Trust: a photo with the facts beside it, never invented numbers. */}
      <section className="reveal mx-auto max-w-6xl px-4 py-12 sm:py-16" aria-labelledby="trust">
        <div className="grid items-center gap-10 lg:grid-cols-2 lg:gap-14">
          <div className="relative order-last lg:order-first">
            <div className="relative aspect-[4/3] overflow-hidden rounded-[2rem] bg-brand-100 shadow-lift sm:aspect-[5/4]">
              <Photo name="consultClinic" sizes="(min-width: 1024px) 45vw, 92vw" />
            </div>
            <div className="float-slow absolute -bottom-5 left-4 flex items-start gap-3 rounded-2xl bg-white p-4 shadow-lift ring-1 ring-brand-100 sm:left-8">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-brand-200 text-brand-900">
                <Icon name="history" />
              </span>
              <span>
                <span className="block text-sm font-bold text-brand-950">
                  {t('landing.trust.cards.access.title')}
                </span>
                <span className="block text-xs text-ink-600">
                  {t('landing.trust.cards.access.text')}
                </span>
              </span>
            </div>
            <span
              aria-hidden="true"
              className="absolute -top-4 -right-3 -z-10 h-28 w-28 rounded-full border-[3px] border-dashed border-gold-300 sm:-right-5"
            />
            <span
              aria-hidden="true"
              className="absolute -top-3 right-6 flex h-12 w-12 items-center justify-center rounded-2xl bg-gold-400 text-brand-950 shadow-card"
            >
              <Icon name="shield" className="h-6 w-6" />
            </span>
          </div>
          <div>
            <h2
              id="trust"
              className="text-3xl leading-tight font-extrabold text-brand-950 sm:text-4xl"
            >
              {t('landing.trust.title')}
              <span className="text-gradient block">{t('landing.trust.titleAccent')}</span>
            </h2>
            <p className="mt-5 text-ink-600 sm:text-lg">{t('landing.trust.intro')}</p>
            <ul className="mt-7 grid gap-3 sm:grid-cols-2">
              {TRUST_CARDS.map(({ key, icon }) => (
                <li
                  key={key}
                  className="rounded-2xl bg-white p-5 shadow-card ring-1 ring-brand-100/70 transition hover:-translate-y-0.5 hover:shadow-lift"
                >
                  <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-gold-100 text-gold-700">
                    <Icon name={icon} className="h-5 w-5" />
                  </span>
                  <h3 className="mt-3 font-extrabold text-brand-950">
                    {t(`landing.trust.cards.${key}.title`)}
                  </h3>
                  <p className="mt-1 text-sm leading-relaxed text-ink-600">
                    {t(`landing.trust.cards.${key}.text`)}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
        <div className="mt-12 rounded-[2rem] bg-gradient-to-r from-brand-200 via-brand-100 to-gold-50 p-6 text-brand-950 sm:p-8">
          <p className="font-extrabold">{t('landing.trust.protectTitle')}</p>
          <ul className="mt-4 grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            {PROTECT.map(({ key, icon }) => (
              <li key={key} className="flex items-start gap-3">
                <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white text-brand-700 shadow-card">
                  <Icon name={icon} className="h-5 w-5" />
                </span>
                <span className="text-sm text-brand-950">{t(`landing.trust.protect.${key}`)}</span>
              </li>
            ))}
          </ul>
        </div>
      </section>

      {/* The care journey: a numbered timeline joined by a line. */}
      <section className="reveal hidden py-6 md:block" aria-labelledby="journey">
        <div className="mx-auto max-w-6xl px-4">
          <div className="mx-auto max-w-2xl text-center">
            <h2 id="journey" className="text-3xl font-extrabold text-brand-950 sm:text-4xl">
              {t('landing.journey.title')}
            </h2>
            <p className="mt-4 text-ink-600 sm:text-lg">{t('landing.journey.intro')}</p>
          </div>
          <div className="relative mt-14">
            <span
              aria-hidden="true"
              className="absolute top-6 right-[12.5%] left-[12.5%] hidden h-0.5 bg-[repeating-linear-gradient(90deg,var(--color-gold-400)_0_10px,transparent_10px_18px)] lg:block"
            />
            <ol className="relative grid gap-8 lg:grid-cols-4 lg:gap-6">
              {JOURNEY.map(({ key, icon, href }, i) => (
                <li
                  key={key}
                  className="relative flex gap-4 lg:flex-col lg:items-center lg:text-center"
                >
                  <span className="relative z-10 flex h-12 w-12 shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-brand-300 to-brand-200 text-lg font-extrabold text-brand-950 ring-4 ring-white shadow-glow">
                    {i + 1}
                  </span>
                  <div className="flex min-w-0 flex-1 flex-col rounded-3xl bg-white p-6 shadow-card ring-1 ring-brand-100/70 transition hover:-translate-y-1 hover:shadow-lift lg:w-full">
                    <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-brand-100 text-brand-700 lg:mx-auto">
                      <Icon name={icon} className="h-6 w-6" />
                    </span>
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

      {/* Why choose: a photo tile (no text on it) beside the features. */}
      <section
        className="reveal mx-auto hidden max-w-6xl px-4 py-14 md:block"
        aria-labelledby="features"
      >
        <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
          <h2 id="features" className="max-w-xl text-3xl font-extrabold text-brand-950 sm:text-4xl">
            {t('landing.why.title')}
          </h2>
          <p className="max-w-md text-ink-600">{t('landing.why.intro')}</p>
        </div>
        <div className="mt-10 grid gap-4 lg:grid-cols-3">
          <div className="relative min-h-80 overflow-hidden rounded-[2rem] bg-brand-100 lg:row-span-3">
            <Photo
              name="clinicianPortrait"
              sizes="(min-width: 1024px) 33vw, 90vw"
              className="object-top"
            />
          </div>
          <ul className="grid gap-4 sm:grid-cols-2 lg:col-span-2">
            {FEATURES.map(({ key, icon }) => (
              <li
                key={key}
                className="group rounded-3xl bg-white p-6 shadow-card ring-1 ring-brand-100/70 transition hover:-translate-y-1 hover:shadow-lift"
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
        </div>
      </section>

      {/* App download / install */}
      <section
        className="reveal browser-only mx-auto max-w-6xl px-4"
        aria-labelledby="android-download"
      >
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
      <section className="reveal mx-auto max-w-6xl px-4 pt-12 pb-6 sm:pt-16" aria-labelledby="pros">
        <div className="grid items-center gap-8 md:grid-cols-2 md:gap-12">
          <div className="relative">
            <div className="relative h-64 overflow-hidden rounded-[2rem] bg-brand-100 shadow-lift md:h-80">
              <Photo name="careTeam" sizes="(min-width: 768px) 45vw, 92vw" />
            </div>
            <span
              aria-hidden="true"
              className="absolute -right-2 -bottom-4 flex h-14 w-14 items-center justify-center rounded-2xl bg-gold-400 text-brand-950 shadow-lift"
            >
              <Icon name="stethoscope" className="h-7 w-7" />
            </span>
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
