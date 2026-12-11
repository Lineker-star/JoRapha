import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { CommunityForm } from '@/components/community/CommunityForm';
import { buttonClass } from '@/components/ui/Button';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { setActivity } from '@/lib/community/actions';
import { loadOverview } from '@/lib/community/load';
import { syncHealth } from '@/lib/community/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';

const HEALTH_TONE = { ok: 'brand', late: 'warning', stale: 'danger', never: 'danger' } as const;

/** The CHWs the supervisor oversees: activities allowed, sync health and visits waiting for review. */
export default async function CommunityPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('community');
  const locale = (await getLocale()) === 'en' ? 'en' : 'fr';
  const format = await getFormatter();
  const loaded = await loadOverview();
  const now = new Date();

  return (
    <>
      <PageHeader
        title={t('overview.title')}
        intro={t('overview.intro')}
        icon="users"
        actions={
          <Link href="/facility/community/visits" className={buttonClass('primary')}>
            {t('overview.toQueue')}
          </Link>
        }
      />
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-8">
        <p role="note" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
          {t('notEmergency')}
        </p>
        {!loaded.ok ? (
          <EmptyState icon="lock" title={t(`load.${loaded.reason}`)} text={t('load.text')} />
        ) : loaded.value.chws.length === 0 ? (
          <EmptyState icon="users" title={t('overview.empty')} text={t('overview.emptyText')} />
        ) : (
          <ul className="space-y-3">
            {loaded.value.chws.map((c) => {
              const health = syncHealth(c.last_sync_at, now);
              return (
                <li key={c.assignment_id}>
                  <Card as="div" className="space-y-3">
                    <div className="flex flex-wrap items-start justify-between gap-3">
                      <div>
                        <p className="text-lg font-bold text-ink-900">
                          {c.chw_name ?? t('overview.unnamed')}
                        </p>
                        <p className="text-sm text-ink-600">{c.catchment}</p>
                      </div>
                      <div className="flex flex-wrap gap-2">
                        <Badge tone={HEALTH_TONE[health]}>
                          {c.last_sync_at
                            ? t(`health.${health}`, {
                                time: format.dateTime(new Date(c.last_sync_at), {
                                  dateStyle: 'medium',
                                  timeStyle: 'short',
                                  timeZone: TIME_ZONE,
                                }),
                              })
                            : t('health.never')}
                        </Badge>
                        {c.danger_to_review > 0 ? (
                          <Badge tone="danger">
                            {t('overview.danger', { count: c.danger_to_review })}
                          </Badge>
                        ) : null}
                        <Badge tone="neutral">
                          {t('overview.toReview', { count: c.to_review })}
                        </Badge>
                        {c.refused_7d > 0 ? (
                          <Badge tone="warning">
                            {t('overview.refused', { count: c.refused_7d })}
                          </Badge>
                        ) : null}
                      </div>
                    </div>
                    <div className="flex flex-wrap gap-3">
                      {loaded.value.activity_types.map((a) => {
                        const active = c.activities.includes(a.code);
                        return (
                          <CommunityForm
                            key={a.code}
                            action={setActivity}
                            className="flex items-center gap-2"
                            tone={active ? 'secondary' : 'primary'}
                            hidden={{
                              assignmentId: c.assignment_id,
                              activity: a.code,
                              active: active ? 'false' : 'true',
                            }}
                            submitLabel={t(active ? 'overview.stop' : 'overview.allow', {
                              activity: locale === 'fr' ? a.label_fr : a.label_en,
                              name: c.chw_name ?? t('overview.unnamed'),
                            })}
                          />
                        );
                      })}
                      {loaded.value.activity_types.length === 0 ? (
                        <p className="text-sm text-ink-600">{t('overview.noActivityTypes')}</p>
                      ) : null}
                    </div>
                  </Card>
                </li>
              );
            })}
          </ul>
        )}
      </div>
    </>
  );
}
