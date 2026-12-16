import { getTranslations } from 'next-intl/server';

import { InfoPage } from '@/components/site/InfoPage';
import { buttonClass } from '@/components/ui/Button';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';

const ABOUT_SECTIONS = ['who', 'what', 'how', 'privacy', 'limits'] as const;

/** Public page about the platform and the pilot. */
export default async function AboutPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations();

  return (
    <InfoPage
      image="/images/photos/team-video.webp"
      icon="heart"
      title={t('info.about.title')}
      intro={t('info.about.intro')}
      contentsLabel={t('info.onThisPage')}
      notice={
        <p className="rounded-2xl bg-amber-50 px-4 py-3 font-medium text-amber-900">
          {t('info.about.pilot')}
        </p>
      }
      sections={ABOUT_SECTIONS.map((k) => ({
        id: k,
        title: t(`info.about.sections.${k}.title`),
        text:
          k === 'limits'
            ? `${t(`info.about.sections.${k}.text`)} ${t('pwa.offline.emergency')}`
            : t(`info.about.sections.${k}.text`),
      }))}
    >
      <div className="flex flex-wrap gap-3 pt-2">
        <Link href="/directory" className={buttonClass('primary')}>
          {t('site.footer.findFacility')}
        </Link>
        <Link href="/help" className={buttonClass('secondary')}>
          {t('info.help.title')}
        </Link>
      </div>
    </InfoPage>
  );
}
