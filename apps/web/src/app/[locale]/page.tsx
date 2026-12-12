import Image from 'next/image';
import { getTranslations } from 'next-intl/server';

import { InstallButton } from '@/components/pwa/Pwa';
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
      {/* Hero */}
      <section className="relative isolate overflow-hidden bg-brand-700">
        <Image
          src="/images/hero-corridor.webp"
          alt={t('home.heroAlt')}
          fill
          priority
          sizes="100vw"
          className="-z-10 object-cover object-right opacity-60"
        />
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-brand-700 via-brand-600/90 to-brand-400/30" />
        <div className="mx-auto flex min-h-[min(34rem,78svh)] max-w-6xl flex-col justify-end px-4 py-10 sm:min-h-0 sm:block sm:py-24 lg:py-28">
          <p className="inline-flex items-center gap-2 self-start rounded-full bg-white/10 px-3 py-1 text-xs font-semibold text-brand-100 ring-1 ring-white/20 sm:text-sm">
            <span className="h-2 w-2 rounded-full bg-accent-500" aria-hidden="true" />
            {t('landing.badge')}
          </p>
          <h1 className="mt-5 max-w-2xl text-[2rem] leading-tight font-bold tracking-tight text-white sm:text-5xl">
            {t('landing.title')}
          </h1>
          <p className="mt-5 max-w-xl text-base text-brand-100 sm:text-lg">{t('landing.lead')}</p>
          <div className="mt-8 flex flex-col gap-3 sm:flex-row sm:flex-wrap">
            {signedIn ? (
              <Link href="/start" className={buttonClass('accent')}>
                {t('landing.openApp')}
                <Icon name="arrowRight" />
              </Link>
            ) : (
              <>
                <Link href="/sign-up" className={buttonClass('accent')}>
                  {t('auth.signUp.title')}
                  <Icon name="arrowRight" />
                </Link>
                <Link href="/sign-in" className={buttonClass('light')}>
                  {t('auth.header.signIn')}
                </Link>
              </>
            )}
            <Link
              href="/directory"
              className={buttonClass('ghost', 'text-white hover:bg-white/10 hover:text-white')}
            >
              <Icon name="search" />
              {t('landing.findCare')}
            </Link>
          </div>
        </div>
      </section>

      {/* Trust strip */}
      <section className="border-b border-slate-200 bg-white">
        <ul className="mx-auto grid max-w-6xl grid-cols-2 gap-4 px-4 py-6 md:grid-cols-4">
          {TRUST.map(({ key, icon }) => (
            <li key={key} className="flex items-center gap-3 text-sm font-semibold text-ink-700">
              <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-brand-50 text-brand-700">
                <Icon name={icon} />
              </span>
              {t(`landing.trust.${key}`)}
            </li>
          ))}
        </ul>
      </section>

      {/* Features */}
      <section className="mx-auto max-w-6xl px-4 py-12 sm:py-20" aria-labelledby="features">
        <div className="max-w-2xl">
          <h2 id="features" className="text-2xl font-bold tracking-tight sm:text-3xl">
            {t('landing.features.title')}
          </h2>
          <p className="mt-3 text-ink-600">{t('landing.features.intro')}</p>
        </div>
        <ul className="mt-6 grid gap-3 sm:mt-10 sm:grid-cols-2 sm:gap-5 lg:grid-cols-3">
          {FEATURES.map(({ key, icon }) => (
            <li
              key={key}
              className="flex gap-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card transition sm:block sm:p-6 sm:hover:-translate-y-0.5 sm:hover:shadow-lift"
            >
              <span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-gradient-to-br from-brand-500 to-brand-700 text-white shadow-sm">
                <Icon name={icon} className="h-6 w-6" />
              </span>
              <div>
                <h3 className="font-semibold sm:mt-5 sm:text-lg">
                  {t(`landing.features.${key}.title`)}
                </h3>
                <p className="mt-1 text-sm leading-relaxed text-ink-600 sm:mt-2">
                  {t(`landing.features.${key}.text`)}
                </p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* How it works */}
      <section className="bg-white py-12 sm:py-20" aria-labelledby="how">
        <div className="mx-auto max-w-6xl px-4">
          <h2 id="how" className="text-2xl font-bold tracking-tight sm:text-3xl">
            {t('landing.how.title')}
          </h2>
          <ol className="mt-10 grid gap-6 md:grid-cols-3">
            {(['step1', 'step2', 'step3'] as const).map((step, i) => (
              <li key={step} className="relative rounded-2xl bg-surface-muted p-6">
                <span className="flex h-10 w-10 items-center justify-center rounded-full bg-brand-600 text-lg font-bold text-white">
                  {i + 1}
                </span>
                <h3 className="mt-4 text-lg font-semibold">{t(`landing.how.${step}.title`)}</h3>
                <p className="mt-2 text-sm text-ink-600">{t(`landing.how.${step}.text`)}</p>
              </li>
            ))}
          </ol>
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
    </>
  );
}
