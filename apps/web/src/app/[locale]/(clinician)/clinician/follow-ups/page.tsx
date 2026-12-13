import { getFormatter, getTranslations } from 'next-intl/server';

import { CloseFollowUp } from '@/components/follow-up/CloseFollowUp';
import { FollowUpItem } from '@/components/follow-up/FollowUpItem';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { loadWorklist } from '@/lib/follow-up/load';
import { TIME_ZONE } from '@/lib/scheduling/rules';

/** Visits this clinician planned that are late or due in the next 14 days: late ones first. */
export default async function FollowUpWorklistPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('followUp');
  const format = await getFormatter();
  const list = await loadWorklist();
  const groups = [
    { key: 'late', rows: list?.follow_ups.filter((f) => f.overdue) ?? [] },
    { key: 'soon', rows: list?.follow_ups.filter((f) => !f.overdue) ?? [] },
  ] as const;
  return (
    <>
      <PageHeader title={t('worklist.title')} intro={t('worklist.intro')} icon="clipboard" />
      <div className="mx-auto max-w-4xl space-y-7 px-4 py-5 lg:py-8">
        {list === null ? (
          <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 text-amber-900">
            {t('loadFailed')}
          </p>
        ) : (
          <>
            <p className="text-sm text-ink-600">
              {t('worklist.asOf', {
                time: format.dateTime(new Date(list.as_of), {
                  timeStyle: 'short',
                  timeZone: TIME_ZONE,
                }),
              })}
            </p>
            {list.follow_ups.length === 0 ? (
              <EmptyState icon="check" title={t('worklist.empty')} text={t('worklist.emptyText')} />
            ) : null}
            {groups
              .filter((g) => g.rows.length > 0)
              .map((g) => (
                <section key={g.key} aria-labelledby={g.key}>
                  <h2 id={g.key} className="text-lg font-bold text-ink-900">
                    {t(`worklist.${g.key}`, { count: g.rows.length })}
                  </h2>
                  <ul className="mt-3 space-y-3">
                    {g.rows.map((f) => (
                      <FollowUpItem
                        key={f.id}
                        item={f}
                        who={[f.patient_name, f.jorapha_id].filter(Boolean).join(' · ')}
                      >
                        <CloseFollowUp item={f} />
                      </FollowUpItem>
                    ))}
                  </ul>
                </section>
              ))}
          </>
        )}
      </div>
    </>
  );
}
