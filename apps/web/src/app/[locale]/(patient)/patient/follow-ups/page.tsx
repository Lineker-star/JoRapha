import { getTranslations } from 'next-intl/server';

import { FollowUpItem } from '@/components/follow-up/FollowUpItem';
import { buttonClass } from '@/components/ui/Button';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';
import { loadMyFollowUps } from '@/lib/follow-up/load';
import { myPatientChoices } from '@/lib/scheduling/load';

/** The visits planned by a clinician, for me and each person whose record I may see, one titled list per person. */
export default async function MyFollowUpsPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('followUp');
  const tc = await getTranslations('clinical');
  const choices = await myPatientChoices((await getAuthState()).userId ?? '', {
    withNotified: true,
  });
  const people = await Promise.all(
    choices.map(async (c) => ({
      id: c.patientId,
      name: c.isSelf ? tc('health.myself') : (c.name ?? tc('health.someone')),
      // Never an empty list for a person whose plan I may not see: a notice about them can lead here.
      canView: c.canView,
      items: c.canView ? await loadMyFollowUps(c.patientId) : [],
    })),
  );
  return (
    <>
      <PageHeader
        title={t('mine.title')}
        intro={t('mine.intro')}
        icon="clipboard"
        actions={
          <Link href="/patient/book" className={buttonClass('primary')}>
            {t('mine.book')}
          </Link>
        }
      />
      <div className="mx-auto max-w-3xl space-y-7 px-4 py-5 lg:py-8">
        {people.length === 0 ? (
          <EmptyState icon="user" title={tc('health.noRecord')} text={tc('health.noRecordText')} />
        ) : null}
        {people.map((p) => (
          <section key={p.id} aria-labelledby={`p-${p.id}`}>
            <h2 id={`p-${p.id}`} className="text-lg font-bold text-ink-900">
              {p.name}
            </h2>
            {!p.canView ? (
              <p className="mt-2 text-ink-700">{t('mine.notShared')}</p>
            ) : p.items === null ? (
              <p role="alert" className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-amber-900">
                {t('loadFailed')}
              </p>
            ) : p.items.length === 0 ? (
              <p className="mt-2 text-ink-600">{t('mine.none')}</p>
            ) : (
              <ul className="mt-3 space-y-3">
                {p.items.map((f) => (
                  <FollowUpItem key={f.id} item={f}>
                    {f.status === 'planned' ? (
                      <p
                        className={`mt-2 rounded-xl px-3 py-2 text-sm ${f.overdue ? 'bg-amber-50 text-amber-900' : 'bg-brand-50 text-brand-900'}`}
                      >
                        {t(f.overdue ? 'mine.late' : 'mine.notBooked')}{' '}
                        <Link href="/patient/book" className="font-semibold underline">
                          {t('mine.book')}
                        </Link>
                      </p>
                    ) : null}
                  </FollowUpItem>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
