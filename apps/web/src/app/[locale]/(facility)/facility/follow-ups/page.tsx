import { getFormatter, getMessages, getTranslations } from 'next-intl/server';

import { ActionForm } from '@/components/ui/ActionForm';
import { Badge, EmptyState, PageHeader } from '@/components/ui/Card';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { assignFollowUp } from '@/lib/follow-up/actions';
import { loadUnassigned } from '@/lib/follow-up/load';
import { dayDate } from '@/lib/follow-up/rules';
import { myAdminFacilities } from '@/lib/scheduling/facilities';
import { TIME_ZONE } from '@/lib/scheduling/rules';

/** Planned visits left without a clinician: a facility admin gives them to a colleague. No health information here. */
export default async function UnassignedFollowUpsPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const { userId, roles } = await requireArea('facility', locale);
  if (!roles.includes('facility_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('followUp');
  const ts = await getTranslations('scheduling');
  const errors = (await getMessages()).followUp.errors;
  const format = await getFormatter();
  const facilities = await Promise.all(
    (await myAdminFacilities(userId ?? '')).map(async (f) => ({
      ...f,
      list: await loadUnassigned(f.id),
    })),
  );
  return (
    <>
      <PageHeader title={t('facility.title')} intro={t('facility.intro')} icon="clipboard" />
      <div className="mx-auto max-w-4xl space-y-7 px-4 py-5 lg:py-8">
        {facilities.length === 0 ? (
          <EmptyState icon="building" title={ts('approvals.noFacility')} />
        ) : null}
        {facilities.map((f) => (
          <section key={f.id} aria-labelledby={`f-${f.id}`}>
            <h2 id={`f-${f.id}`} className="text-lg font-bold text-ink-900">
              {f.name}
            </h2>
            {f.list?.hidden ? (
              <p role="status" className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-amber-900">
                {t('facility.hidden', { count: f.list.hidden })}
              </p>
            ) : null}
            {f.list?.more ? (
              <p role="status" className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-amber-900">
                {t('worklist.more')}
              </p>
            ) : null}
            {f.list === null ? (
              <p role="alert" className="mt-3 rounded-xl bg-amber-50 px-4 py-3 text-amber-900">
                {t('loadFailed')}
              </p>
            ) : f.list.follow_ups.length === 0 ? (
              f.list.hidden > 0 ? null : (
                <div className="mt-3">
                  <EmptyState icon="check" title={t('facility.empty')} />
                </div>
              )
            ) : (
              <ul className="mt-3 space-y-3">
                {f.list.follow_ups.map((row) => (
                  <li
                    key={row.id}
                    className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card"
                  >
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <p className="font-mono font-semibold text-ink-900">
                        {row.jorapha_id ?? t('noId')}
                      </p>
                      <Badge tone={row.overdue ? 'warning' : 'brand'}>
                        {t(row.overdue ? 'status.overdue' : 'status.planned')}
                      </Badge>
                    </div>
                    <p className="mt-1 text-ink-900">
                      {t('dueOn', {
                        date: format.dateTime(dayDate(row.due_on), {
                          dateStyle: 'full',
                          timeZone: TIME_ZONE,
                        }),
                      })}
                    </p>
                    <p className="text-sm text-ink-600">
                      {t('facility.was', { name: row.practitioner_name ?? t('aClinician') })}
                    </p>
                    {f.list!.clinicians.length === 0 ? (
                      <p className="mt-2 text-sm text-amber-900">{t('facility.nobody')}</p>
                    ) : (
                      <ActionForm
                        action={assignFollowUp}
                        errors={errors}
                        hidden={{ followUpId: row.id }}
                        submitLabel={t('facility.assign')}
                        className="mt-3 flex flex-wrap items-end gap-3"
                      >
                        <label className="block min-w-56 flex-1 text-sm font-semibold text-ink-900">
                          {t('facility.to')}
                          <select
                            name="roleId"
                            required
                            defaultValue=""
                            className="mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3"
                          >
                            <option value="" disabled>
                              {t('consult.choose')}
                            </option>
                            {f.list!.clinicians.map((c) => (
                              <option key={c.role_id} value={c.role_id}>
                                {c.name ?? t('aClinician')}
                              </option>
                            ))}
                          </select>
                        </label>
                      </ActionForm>
                    )}
                  </li>
                ))}
              </ul>
            )}
          </section>
        ))}
      </div>
    </>
  );
}
