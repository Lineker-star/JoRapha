import { getTranslations } from 'next-intl/server';

import { InfoPage } from '@/components/site/InfoPage';
import { buttonClass } from '@/components/ui/Button';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';

const HELP_TOPICS = [
  'account',
  'booking',
  'appointments',
  'family',
  'prices',
  'offline',
  'privacy',
  'professionals',
] as const;

/** Public help: how to use what JoRapha offers today. No health advice. */
export default async function HelpPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations();
  const { userId } = await getAuthState();

  return (
    <InfoPage
      image="/images/photos/video-patient.webp"
      icon="book"
      title={t('info.help.title')}
      intro={t('info.help.intro')}
      contentsLabel={t('info.onThisPage')}
      notice={
        <p className="flex items-start gap-3 rounded-2xl bg-accent-50 px-4 py-3 font-medium text-accent-700">
          <Icon name="alert" className="mt-0.5 h-5 w-5 shrink-0" />
          {t('pwa.offline.emergency')}
        </p>
      }
      sections={HELP_TOPICS.map((k) => ({
        id: k,
        title: t(`info.help.topics.${k}.title`),
        text: t(`info.help.topics.${k}.text`),
      }))}
    >
      <section className="rounded-2xl bg-brand-200 p-5 text-brand-950">
        <h2 className="text-lg font-semibold">{t('info.help.contact')}</h2>
        <p className="mt-1 text-brand-950">{t('info.help.contactText')}</p>
        <div className="mt-4 flex flex-wrap gap-3">
          <Link
            href={userId ? '/account/support' : '/sign-in'}
            className={buttonClass('secondary')}
          >
            {userId ? t('info.help.contact') : t('info.help.signInToContact')}
          </Link>
          <Link
            href="/privacy"
            className="inline-flex min-h-12 items-center font-semibold text-brand-950 underline"
          >
            {t('site.footer.privacy')}
          </Link>
        </div>
      </section>
    </InfoPage>
  );
}
