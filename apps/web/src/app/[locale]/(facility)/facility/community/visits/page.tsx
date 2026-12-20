import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { CommunityForm } from '@/components/community/CommunityForm';
import { buttonClass } from '@/components/ui/Button';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { reviewVisit } from '@/lib/community/actions';
import { loadVisits } from '@/lib/community/load';
import { answerText, phoneClockLooksWrong, shortRef } from '@/lib/community/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';

/**
 * Visits still open for the supervisor (waiting for review or follow-up asked): danger signs first, then referral
 * requests. Answers are shown with the form's labels; the free-text note is the CHW's observation, never a clinical
 * finding. Each visit shows when it happened (phone clock) and when it arrived, its referral destination and its
 * review history. Every read is audited.
 */
export default async function VisitQueuePage({
  params,
  searchParams,
}: LocaleParams & { searchParams: Promise<{ all?: string }> }) {
  await resolveLocaleParam(params);
  const all = (await searchParams).all === '1';
  const t = await getTranslations('community');
  const locale = (await getLocale()) === 'en' ? 'en' : 'fr';
  const format = await getFormatter();
  const loaded = await loadVisits(all ? 'all' : 'open');
  const when = (iso: string) =>
    format.dateTime(new Date(iso), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: TIME_ZONE,
    });
  const yesNo = { yes: t('queue.yes'), no: t('queue.no') };

  return (
    <>
      <PageHeader
        title={t('queue.title')}
        intro={t('queue.intro')}
        icon="clipboard"
        actions={
          <Link
            href={all ? '/facility/community/visits' : '/facility/community/visits?all=1'}
            className={buttonClass('secondary')}
          >
            {t(all ? 'queue.onlyWaiting' : 'queue.showAll')}
          </Link>
        }
      />
      <div className="mx-auto max-w-4xl space-y-4 px-4 py-8">
        <p role="note" className="rounded-xl bg-amber-50 p-4 text-sm text-amber-900">
          {t('notEmergency')}
        </p>
        {!loaded.ok ? (
          <EmptyState icon="lock" title={t(`load.${loaded.reason}`)} text={t('load.text')} />
        ) : loaded.value.visits.length === 0 ? (
          <EmptyState icon="check" title={t('queue.empty')} text={t('queue.emptyText')} />
        ) : (
          <>
            {loaded.value.hasMore ? (
              <p role="status" className="rounded-xl bg-slate-100 p-3 text-sm text-ink-800">
                {t('queue.more', { shown: loaded.value.visits.length, total: loaded.value.total })}
              </p>
            ) : null}
            <ul className="space-y-4">
              {loaded.value.visits.map((v) => {
                const fields = v.form.fields;
                const headingId = `visit-${v.id}`;
                const dangerLabels = fields
                  .filter((f) => v.danger_signs.includes(f.key))
                  .map((f) => (locale === 'fr' ? f.label_fr : f.label_en));
                const hasDanger = v.danger_signs.length > 0;
                return (
                  <li key={v.id}>
                    <Card
                      as="article"
                      className={`space-y-3 ${hasDanger ? 'border-2 border-red-300' : ''}`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-2">
                        <div>
                          <h2 id={headingId} className="text-lg font-bold text-ink-900">
                            {v.household ?? t('queue.household')}
                            {v.village ? ` · ${v.village}` : ''}
                            {` · ${t('queue.ref', { ref: shortRef(v.household_id) })}`}
                          </h2>
                          <p className="text-sm text-ink-600">
                            {t('queue.by', {
                              name: v.chw_name ?? t('overview.unnamed'),
                              catchment: v.catchment,
                            })}
                          </p>
                          <p className="text-sm text-ink-600">
                            {v.visited_at
                              ? `${t('queue.visited', { time: when(v.visited_at) })} · `
                              : ''}
                            {t('queue.received', { time: when(v.received_at) })}
                          </p>
                          {phoneClockLooksWrong(v.visited_at, v.received_at) ? (
                            <p className="text-sm font-medium text-amber-900">
                              {t('queue.clockWrong')}
                            </p>
                          ) : null}
                        </div>
                        <div className="flex flex-wrap gap-2">
                          {hasDanger ? (
                            <Badge tone="danger">
                              {t('queue.dangerCount', { count: v.danger_signs.length })}
                            </Badge>
                          ) : null}
                          {v.referral_requested ? (
                            <Badge tone="warning">
                              {v.referral_facility
                                ? t('queue.referralTo', { facility: v.referral_facility })
                                : t('queue.referral')}
                            </Badge>
                          ) : hasDanger ? (
                            <Badge tone="danger">{t('queue.noReferral')}</Badge>
                          ) : null}
                          <Badge tone={v.review_status === 'approved' ? 'brand' : 'neutral'}>
                            {t(`status.${v.review_status}`)}
                          </Badge>
                        </div>
                      </div>
                      {dangerLabels.length ? (
                        <p className="text-sm font-semibold text-red-900">
                          {t('queue.dangerList', { list: dangerLabels.join(', ') })}
                        </p>
                      ) : null}
                      <p className="text-sm font-semibold text-ink-700">
                        {locale === 'fr' ? v.form.title_fr : v.form.title_en}
                        {` · v${String(v.form.version)}`}
                      </p>
                      <dl className="grid gap-x-4 gap-y-1 text-sm sm:grid-cols-2">
                        {fields.map((f) => {
                          const text = answerText(f, v.answers[f.key], locale, yesNo);
                          if (text === null) return null;
                          const danger = v.danger_signs.includes(f.key);
                          return (
                            <div
                              key={f.key}
                              className={
                                danger ? 'rounded bg-red-50 px-2 font-semibold text-red-900' : ''
                              }
                            >
                              <dt className="inline">
                                {locale === 'fr' ? f.label_fr : f.label_en}
                              </dt>
                              {': '}
                              <dd className="inline">
                                {text}
                                {f.type === 'text' ? ` ${t('queue.observation')}` : ''}
                                {danger ? ` — ${t('queue.dangerMark')}` : ''}
                              </dd>
                            </div>
                          );
                        })}
                      </dl>
                      {v.reviews.length ? (
                        <ol
                          aria-label={t('queue.history')}
                          className="space-y-1 rounded-xl bg-slate-100 p-3 text-sm text-ink-800"
                        >
                          {v.reviews.map((r, i) => (
                            <li key={i}>
                              {t('queue.historyLine', {
                                decision: t(`status.${r.decision}`),
                                by: r.by ?? t('overview.unnamed'),
                                time: when(r.at),
                              })}
                              {r.note ? ` — ${r.note}` : ''}
                            </li>
                          ))}
                        </ol>
                      ) : null}
                      {v.review_status !== 'approved' ? (
                        <div className="grid gap-3 sm:grid-cols-2">
                          {(['follow_up', 'approved'] as const).map((decision) => {
                            const noteRequired = hasDanger || decision === 'follow_up';
                            return (
                              <CommunityForm
                                key={decision}
                                action={reviewVisit}
                                tone={decision === 'approved' ? 'primary' : 'secondary'}
                                hidden={{ visitId: v.id, decision }}
                                submitLabel={t(`queue.${decision}`)}
                                doneMessage={t('queue.saved')}
                              >
                                <label
                                  className="block text-sm font-semibold text-ink-900"
                                  htmlFor={`note-${v.id}-${decision}`}
                                >
                                  {t(noteRequired ? 'queue.noteRequired' : 'queue.note')}
                                </label>
                                <textarea
                                  id={`note-${v.id}-${decision}`}
                                  name="note"
                                  rows={2}
                                  maxLength={1000}
                                  required={noteRequired}
                                  aria-required={noteRequired}
                                  aria-describedby={headingId}
                                  className="w-full rounded-xl border border-slate-300 p-2 focus-visible:ring-2 focus-visible:ring-brand-700"
                                />
                              </CommunityForm>
                            );
                          })}
                        </div>
                      ) : null}
                    </Card>
                  </li>
                );
              })}
            </ul>
          </>
        )}
      </div>
    </>
  );
}
