import { getFormatter, getTranslations } from 'next-intl/server';

import { Field } from '@/components/auth/FormParts';
import { ActionForm } from '@/components/ui/ActionForm';
import { Badge, type BadgeTone, EmptyState, PageHeader } from '@/components/ui/Card';
import { Stat } from '@/components/ui/Stat';
import { Link, redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { applyAuditFilters, clearAuditFilters } from '@/lib/audit/actions';
import { readFilterCookie } from '@/lib/audit/filters';
import { loadAuditReview } from '@/lib/audit/load';
import { AUDIT_ACTIONS, OUTCOMES, readCursor, reviewHref } from '@/lib/audit/review';
import { buttonClass } from '@/components/ui/Button';
import { requireArea } from '@/lib/auth/session';
import { TIME_ZONE } from '@/lib/scheduling/rules';

const select =
  'mt-1 block min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base focus:border-brand-600 focus:ring-2 focus:ring-brand-100 focus:outline-none';

const outcomeTone = (o: string): BadgeTone =>
  o === 'success' ? 'neutral' : o === 'denied' ? 'warning' : 'danger';

/** The audit trail (RULE-10, PRD-ID-014), for platform admins with two-step sign-in. Each review is itself recorded. */
export default async function AuditReviewPage({
  params,
  searchParams,
}: LocaleParams & { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  const locale = await resolveLocaleParam(params);
  const { roles } = await requireArea('admin', locale);
  if (!roles.includes('platform_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('audit');
  const format = await getFormatter();
  const when = (at: string) =>
    format.dateTime(new Date(at), {
      dateStyle: 'medium',
      timeStyle: 'medium',
      timeZone: TIME_ZONE,
    });
  const day = (at: string) =>
    format.dateTime(new Date(at), { dateStyle: 'medium', timeZone: TIME_ZONE });
  // Filters come from a short-lived cookie, never from the address (a JoRapha ID must not reach request logs).
  const filters = await readFilterCookie();
  const cursor = readCursor(await searchParams);
  const result = await loadAuditReview(filters, cursor);
  const formErrors = {
    patientFormat: t('errors.patientFormat'),
    tryAgain: t('errors.tryAgain'),
  };
  const review = 'data' in result ? result.data : null;
  const last = review?.events.at(-1);
  const actionLabel = (a: string) =>
    (AUDIT_ACTIONS as readonly string[]).includes(a)
      ? t(`actions.${a as (typeof AUDIT_ACTIONS)[number]}`)
      : a;

  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} icon="history" />
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-5 lg:py-8">
        <details
          open={Object.values(filters).some(Boolean)}
          className="rounded-2xl border border-slate-200/80 bg-white shadow-card"
        >
          <summary className="flex min-h-14 cursor-pointer items-center px-4 font-semibold text-brand-800">
            {t('filters.title')}
          </summary>
          <ActionForm
            action={applyAuditFilters}
            errors={formErrors}
            submitLabel={t('filters.apply')}
            className="grid gap-4 border-t border-slate-200/70 p-4 sm:grid-cols-2 lg:grid-cols-3"
          >
            <Field
              label={t('filters.from')}
              name="from"
              type="date"
              defaultValue={filters.from ?? ''}
            />
            <Field label={t('filters.to')} name="to" type="date" defaultValue={filters.to ?? ''} />
            <label className="block">
              <span className="text-sm font-medium text-ink-900">{t('filters.action')}</span>
              <select name="action" defaultValue={filters.action ?? ''} className={select}>
                <option value="">{t('filters.all')}</option>
                {AUDIT_ACTIONS.map((a) => (
                  <option key={a} value={a}>
                    {t(`actions.${a}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-sm font-medium text-ink-900">{t('filters.outcome')}</span>
              <select name="outcome" defaultValue={filters.outcome ?? ''} className={select}>
                <option value="">{t('filters.all')}</option>
                {OUTCOMES.map((o) => (
                  <option key={o} value={o}>
                    {t(`outcomes.${o}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block">
              <span className="text-sm font-medium text-ink-900">{t('filters.role')}</span>
              <select name="role" defaultValue={filters.role ?? ''} className={select}>
                <option value="">{t('filters.all')}</option>
                {[
                  ...new Set([
                    ...(review?.summary.roles ?? []),
                    ...(filters.role ? [filters.role] : []),
                  ]),
                ].map((r) => (
                  <option key={r} value={r}>
                    {r}
                  </option>
                ))}
              </select>
            </label>
            <Field
              label={t('filters.patient')}
              hint={t('filters.patientHint')}
              name="patient"
              defaultValue={filters.patient ?? ''}
              autoComplete="off"
            />
            <p className="text-xs text-ink-600 sm:col-span-2 lg:col-span-3">{t('filters.note')}</p>
          </ActionForm>
          {Object.values(filters).some(Boolean) ? (
            <ActionForm
              action={clearAuditFilters}
              errors={formErrors}
              submitLabel={t('filters.clear')}
              tone="secondary"
              className="px-4 pb-4"
            />
          ) : null}
        </details>

        {'error' in result ? (
          // A failed read must never look like an empty trail.
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">
            {t(`errors.${result.error}`)}
          </p>
        ) : null}

        {review ? (
          <>
            {filters.patient ? (
              <p className="text-base font-semibold text-ink-900">
                {t('forPatient', { id: filters.patient })}
              </p>
            ) : null}
            {review.patient_status &&
            ['merged', 'entered_in_error', 'inactive'].includes(review.patient_status) ? (
              <p role="alert" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950">
                {t(
                  `patientStatus.${review.patient_status as 'merged' | 'entered_in_error' | 'inactive'}`,
                )}
              </p>
            ) : null}
            <p className="text-sm text-ink-700">
              {t('period', { from: day(review.from), to: day(review.to) })}
            </p>
            <p className="text-xs text-ink-600">{t('statsScope')}</p>
            <div className="grid grid-cols-2 gap-3 lg:grid-cols-4">
              <Stat
                label={t('stats.total')}
                value={review.summary.total}
                unavailable=""
                icon="history"
              />
              <Stat
                label={t('stats.denied')}
                value={review.summary.denied}
                unavailable=""
                icon="lock"
                tone={review.summary.denied > 0 ? 'amber' : 'slate'}
              />
              <Stat
                label={t('stats.breakGlass')}
                value={review.summary.break_glass}
                unavailable=""
                icon="alert"
                tone={review.summary.break_glass > 0 ? 'red' : 'slate'}
              />
              <Stat
                label={t('stats.errors')}
                value={review.summary.errors}
                unavailable=""
                icon="x"
                tone={review.summary.errors > 0 ? 'red' : 'slate'}
              />
            </div>
            <p className="text-sm text-ink-600">
              {AUDIT_ACTIONS.filter((a) => review.summary.by_action[a])
                .map((a) =>
                  t('byAction', {
                    action: t(`actions.${a}`),
                    count: review.summary.by_action[a] ?? 0,
                  }),
                )
                .join(' · ')}
            </p>

            {review.events.length === 0 ? (
              <EmptyState
                icon="history"
                title={filters.patient ? t('noneForPatient') : t('none')}
              />
            ) : (
              <ul className="divide-y divide-slate-200 overflow-hidden rounded-2xl border border-slate-200/80 bg-white shadow-card">
                {review.events.map((e) => (
                  <li
                    key={e.id}
                    className="grid gap-1 p-4 text-sm lg:grid-cols-[12rem_1fr_auto] lg:gap-4"
                  >
                    <p className="text-ink-600 tabular-nums">{when(e.occurred_at)}</p>
                    <div className="space-y-1">
                      <p className="font-medium text-ink-900">
                        {t('line', {
                          who: e.actor_name ?? (e.has_actor ? t('noName') : t('nobody')),
                          role: e.actor_role ?? t('noRole'),
                          action: actionLabel(e.action),
                          entity: e.entity,
                        })}
                      </p>
                      <p className="text-ink-600">
                        {[
                          e.patient ? t('patient', { id: e.patient }) : null,
                          e.purpose ? t('purpose', { purpose: e.purpose }) : null,
                          e.entity_id ? t('entityId', { id: e.entity_id.slice(-6) }) : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                      {e.reason ? (
                        <p className="text-ink-700">{t('reason', { reason: e.reason })}</p>
                      ) : e.reason_typed ? (
                        <p className="text-ink-600 italic">{t('reasonTyped')}</p>
                      ) : null}
                    </div>
                    <div className="flex flex-wrap gap-2 lg:justify-end">
                      {e.action === 'break_glass' ? (
                        <Badge tone="danger">{t('actions.break_glass')}</Badge>
                      ) : null}
                      <Badge tone={outcomeTone(e.outcome)}>{t(`outcomes.${e.outcome}`)}</Badge>
                    </div>
                  </li>
                ))}
              </ul>
            )}
            <div className="flex flex-wrap gap-3">
              {cursor.before ? (
                <Link href={reviewHref()} prefetch={false} className={buttonClass('secondary')}>
                  {t('newest')}
                </Link>
              ) : null}
              {review.more && last ? (
                <Link href={reviewHref(last)} prefetch={false} className={buttonClass('secondary')}>
                  {t('older')}
                </Link>
              ) : null}
            </div>
            <p className="text-xs text-ink-600">{t('recorded')}</p>
          </>
        ) : null}
      </div>
    </>
  );
}
