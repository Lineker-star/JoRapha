import Image from 'next/image';
import { getTranslations } from 'next-intl/server';

import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { areaHref, areas } from '@/lib/areas';
import { InstallButton } from '@/components/pwa/Pwa';
import { androidApkUrl } from '@/lib/downloads';
import { getAuthState } from '@/lib/auth/session';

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
      <section className="relative isolate overflow-hidden">
        <Image
          src="/images/hero-corridor.webp"
          alt={t('home.heroAlt')}
          fill
          priority
          sizes="100vw"
          className="-z-10 object-cover object-right"
        />
        <div className="absolute inset-0 -z-10 bg-gradient-to-r from-white via-white/85 to-white/10" />
        <div className="mx-auto max-w-5xl px-4 py-16 md:py-24">
          <h1 className="max-w-xl text-4xl font-semibold tracking-tight md:text-5xl">
            {t('home.title')}
          </h1>
          <p className="mt-4 max-w-xl text-lg text-ink-600">{t('common.tagline')}</p>
          <p className="mt-2 max-w-xl text-ink-600">{t('home.intro')}</p>
          {signedIn ? null : (
            <div className="mt-6 flex flex-wrap gap-3">
              <Link
                href="/sign-up"
                className="inline-flex min-h-12 items-center rounded-lg bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700"
              >
                {t('auth.signUp.title')}
              </Link>
              <Link
                href="/sign-in"
                className="inline-flex min-h-12 items-center rounded-lg border border-brand-600 bg-white px-5 font-semibold text-brand-700 hover:bg-brand-50"
              >
                {t('auth.header.signIn')}
              </Link>
            </div>
          )}
        </div>
      </section>

      {apk ? (
        <section className="mx-auto max-w-5xl px-4 pt-12" aria-labelledby="android-download">
          <div className="rounded-2xl border border-brand-100 bg-brand-50 p-6">
            <h2 id="android-download" className="text-xl font-semibold">
              {t('home.download.title')}
            </h2>
            <p className="mt-2 text-ink-600">{t('home.download.intro')}</p>
            <a
              href={apk}
              className="mt-4 inline-flex min-h-12 items-center rounded-lg bg-brand-600 px-5 font-semibold text-white hover:bg-brand-700"
              data-testid="android-download"
            >
              {t('home.download.button')}
            </a>
            <p className="mt-3 text-sm text-ink-600">{t('home.download.steps')}</p>
            <p className="mt-1 text-sm text-ink-600">{t('home.download.ios')}</p>
            <div className="mt-4">
              <InstallButton />
            </div>
          </div>
        </section>
      ) : null}

      <section className="mx-auto max-w-5xl px-4 py-12">
        <h2 className="text-xl font-semibold">{t('home.chooseArea')}</h2>
        <ul className="mt-6 grid gap-6 sm:grid-cols-2">
          {areas.map(({ id, image }) => (
            <li key={id}>
              <Link
                href={areaHref(id)}
                className="group block overflow-hidden rounded-2xl border border-slate-200 transition hover:border-brand-500 hover:shadow-md"
              >
                <Image
                  src={image}
                  alt={t(`areas.${id}.imageAlt`)}
                  width={900}
                  height={600}
                  className="h-44 w-full object-cover"
                />
                <div className="p-5">
                  <h3 className="font-semibold group-hover:text-brand-700">
                    {t(`areas.${id}.title`)}
                  </h3>
                  <p className="mt-1 text-sm text-ink-600">{t(`areas.${id}.description`)}</p>
                </div>
              </Link>
            </li>
          ))}
        </ul>
        <Link
          href="/directory"
          className="mt-8 block text-lg font-semibold text-brand-700 hover:underline"
        >
          {t('directory.title')}
        </Link>
        <Link
          href="/apply"
          className="mt-8 inline-block font-medium text-brand-700 hover:underline"
        >
          {t('credentialing.apply.title')}
        </Link>
      </section>
    </>
  );
}
