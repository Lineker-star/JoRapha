import { getTranslations } from 'next-intl/server';

import { InstallButton } from '@/components/pwa/Pwa';
import { buttonClass } from '@/components/ui/Button';
import { Icon, type IconName } from '@/components/ui/Icon';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { androidApkUrl } from '@/lib/downloads';

const ANDROID: { key: 'download' | 'allow' | 'open'; icon: IconName }[] = [
  { key: 'download', icon: 'download' },
  { key: 'allow', icon: 'shield' },
  { key: 'open', icon: 'phone' },
];

const IPHONE: { key: 'safari' | 'share' | 'add'; icon: IconName }[] = [
  { key: 'safari', icon: 'globe' },
  { key: 'share', icon: 'share' },
  { key: 'add', icon: 'plus' },
];

function Steps({
  steps,
  t,
}: {
  steps: { key: string; icon: IconName }[];
  t: (key: string) => string;
}) {
  return (
    <ol className="mt-5 space-y-3">
      {steps.map(({ key, icon }, i) => (
        <li key={key} className="flex items-start gap-3 rounded-2xl bg-brand-50 p-3">
          <span className="relative flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-white text-brand-800 shadow-card">
            <Icon name={icon} className="h-5 w-5" />
            <span className="absolute -top-1.5 -left-1.5 flex h-5 w-5 items-center justify-center rounded-full bg-gold-400 text-[0.7rem] font-bold text-brand-950">
              {i + 1}
            </span>
          </span>
          <span className="min-w-0 pt-0.5">
            <span className="block font-semibold text-ink-900">{t(`${key}.title`)}</span>
            <span className="block text-sm text-ink-700">{t(`${key}.text`)}</span>
          </span>
        </li>
      ))}
    </ol>
  );
}

/**
 * How to put JoRapha on a phone: the Android test build (.apk, synthetic data only) and, on iPhone, the web app added
 * to the home screen (no App Store version yet). Public page.
 */
export default async function InstallPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('install');
  const apk = androidApkUrl();
  const android = await getTranslations('install.android');
  const iphone = await getTranslations('install.iphone');
  // Step keys are built from the lists above (`download.title`, ...); every one exists in both locales.
  const at = (key: string) => android(key as Parameters<typeof android>[0]);
  const it = (key: string) => iphone(key as Parameters<typeof iphone>[0]);

  return (
    <div className="mx-auto max-w-5xl px-4 pt-4 pb-12 sm:pt-8">
      <header className="rounded-[2rem] bg-gradient-to-br from-brand-200 to-brand-100 px-5 py-8 text-brand-950 sm:px-10">
        <p className="inline-flex items-center gap-2 rounded-full bg-white px-3 py-1 text-xs font-bold text-brand-900">
          <span className="h-2 w-2 rounded-full bg-gold-500" aria-hidden="true" />
          {t('eyebrow')}
        </p>
        <h1 className="mt-4 text-3xl font-extrabold sm:text-4xl">{t('title')}</h1>
        <p className="mt-3 max-w-2xl text-ink-700">{t('intro')}</p>
      </header>

      <div className="mt-6 grid gap-5 md:grid-cols-2">
        <section
          aria-labelledby="install-android"
          className="rounded-[1.75rem] border border-brand-100 bg-white p-5 shadow-card sm:p-7"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-200 text-brand-900">
              <Icon name="download" className="h-6 w-6" />
            </span>
            <div>
              <h2 id="install-android" className="text-xl font-bold text-brand-950">
                {at('title')}
              </h2>
              <p className="text-sm text-ink-600">{at('subtitle')}</p>
            </div>
          </div>
          {apk ? (
            <a
              href={apk}
              className={buttonClass('gold', 'mt-5 w-full')}
              data-testid="install-android-download"
            >
              <Icon name="download" />
              {at('button')}
            </a>
          ) : (
            <p className="mt-5 rounded-xl bg-brand-50 p-3 text-sm text-ink-700">{at('none')}</p>
          )}
          <Steps steps={ANDROID} t={at} />
          <p className="mt-4 rounded-xl bg-gold-50 p-3 text-sm text-gold-700">{at('test')}</p>
        </section>

        <section
          aria-labelledby="install-iphone"
          className="rounded-[1.75rem] border border-brand-100 bg-white p-5 shadow-card sm:p-7"
        >
          <div className="flex items-center gap-3">
            <span className="flex h-12 w-12 items-center justify-center rounded-2xl bg-gold-100 text-gold-700">
              <Icon name="share" className="h-6 w-6" />
            </span>
            <div>
              <h2 id="install-iphone" className="text-xl font-bold text-brand-950">
                {it('title')}
              </h2>
              <p className="text-sm text-ink-600">{it('subtitle')}</p>
            </div>
          </div>
          <Steps steps={IPHONE} t={it} />
          <p className="mt-4 rounded-xl bg-brand-50 p-3 text-sm text-ink-700">{it('later')}</p>
        </section>
      </div>

      <section
        aria-labelledby="install-web"
        className="mt-5 flex flex-col items-start gap-4 rounded-[1.75rem] bg-brand-50 p-5 sm:flex-row sm:items-center sm:justify-between sm:p-7"
      >
        <div>
          <h2 id="install-web" className="text-lg font-bold text-brand-950">
            {t('web.title')}
          </h2>
          <p className="mt-1 text-sm text-ink-700">{t('web.text')}</p>
        </div>
        <InstallButton />
      </section>
    </div>
  );
}
