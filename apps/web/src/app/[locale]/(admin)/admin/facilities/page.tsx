import { DAYS } from '@jorapha/domain';
import { getFormatter, getMessages, getTranslations } from 'next-intl/server';

import { Field } from '@/components/auth/FormParts';
import { SelectField } from '@/components/support/Fields';
import { ActionForm } from '@/components/ui/ActionForm';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { loadApplicationQueue } from '@/lib/facility/load';
import { dayText } from '@/lib/facility/profile';
import {
  REGISTRATION_REFUSALS,
  REGISTRATION_SOURCES,
  sameName,
  type StaffApplication,
  unusualServices,
} from '@/lib/facility/registration';
import { approveApplication, refuseApplication } from '@/lib/facility/registrationActions';
import { TIME_ZONE } from '@/lib/scheduling/rules';

const tick = 'flex min-h-12 items-start gap-3 text-sm';

async function Application({ a, errors }: { a: StaffApplication; errors: Record<string, string> }) {
  const t = await getTranslations('register');
  const tp = await getTranslations('places');
  const td = await getTranslations('directory');
  const format = await getFormatter();
  const unusual = unusualServices(a.kind, a.services);
  // The database refuses this approval too: a removed place goes through its own check and restore.
  const removed = a.similar.some((s) => s.blocks);
  const words = { closed: td('closed'), allDay: tp('allDay'), notGiven: td('notGiven') };
  return (
    <Card as="li" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h2 className="text-xl font-semibold text-brand-950">{a.name}</h2>
          <p className="text-sm text-ink-600">
            {[td(`types.${a.kind}`), t(`ownerships.${a.ownership}`)].join(' · ')}
          </p>
        </div>
        <Badge tone="warning">{t('status.pending')}</Badge>
      </div>
      <div className="space-y-1 text-sm text-ink-700">
        <p>
          {t('mine.sent', {
            date: format.dateTime(new Date(a.submitted_at), {
              dateStyle: 'medium',
              timeStyle: 'short',
              timeZone: TIME_ZONE,
            }),
          })}
        </p>
        <p>{t('review.contact', { name: a.contact_name, role: a.contact_role })}</p>
        <p>
          {a.account_name
            ? t('review.account', { name: a.account_name })
            : t('review.accountUnknown')}
        </p>
        {a.account_name && !sameName(a.account_name, a.contact_name) ? (
          <p role="note" className="rounded-xl bg-amber-50 px-3 py-2 font-medium text-amber-950">
            {t('review.accountDiffers')}
          </p>
        ) : null}
        <p>{t('review.licence', { number: a.licence_number })}</p>
        <p>{[a.address, a.town, t(`regions.${a.region}`)].join(', ')}</p>
        <p>
          <a href={`tel:${a.phone}`} className="font-medium text-brand-700 underline">
            {a.phone}
          </a>
        </p>
        <p>
          {t('review.services', { list: a.services.map((s) => td(`services.${s}`)).join(', ') })}
        </p>
        <p>
          <a
            href={`https://www.openstreetmap.org/?mlat=${a.lat}&mlon=${a.lng}#map=17/${a.lat}/${a.lng}`}
            target="_blank"
            rel="noreferrer noopener"
            className="font-medium text-brand-700 underline"
          >
            {t('review.map')}
          </a>
          <span className="ml-2 text-ink-600">{[a.lat, a.lng].join(', ')}</span>
        </p>
      </div>
      {a.hours ? (
        <details>
          <summary className="min-h-11 cursor-pointer py-2 text-sm font-medium">
            {td('hours')}
          </summary>
          <ul className="text-sm text-ink-700">
            {DAYS.map((d) => (
              <li key={d}>
                {tp('dayLine', { day: td(`days.${d}`), hours: dayText(a.hours, d, words) })}
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <p className="text-sm text-ink-600">{td('noHours')}</p>
      )}
      {unusual.length > 0 ? (
        <p role="note" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950">
          {t('review.unusual', { list: unusual.map((s) => td(`services.${s}`)).join(', ') })}
        </p>
      ) : null}
      {a.other_applications.length > 0 ? (
        <div role="note" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <p className="font-semibold">{t('review.otherApplications')}</p>
          <ul className="mt-1 list-disc pl-5">
            {a.other_applications.map((o, i) => (
              <li key={i}>
                {[
                  o.name,
                  o.town,
                  t('mine.sent', {
                    date: format.dateTime(new Date(o.submitted_at), {
                      dateStyle: 'medium',
                      timeZone: TIME_ZONE,
                    }),
                  }),
                ].join(' · ')}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {a.similar.length > 0 ? (
        <div role="note" className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950">
          <p className="font-semibold">{t('review.similar')}</p>
          {!removed && a.similar.some((s) => s.state === 'removed') ? (
            <p className="mt-1 font-medium text-red-800">{t('review.removedNear')}</p>
          ) : null}
          <ul className="mt-1 list-disc pl-5">
            {a.similar.map((s, i) => (
              <li key={i}>
                {[
                  s.name === s.organization ? s.name : `${s.name} (${s.organization})`,
                  s.town,
                  s.metres === null ? null : t('review.metres', { metres: s.metres }),
                  s.same_phone ? t('review.samePhone') : null,
                  s.same_name ? t('review.sameName') : null,
                  s.same_licence ? t('review.sameLicence') : null,
                ]
                  .filter(Boolean)
                  .join(' · ')}
                <span className="ml-2">
                  <Badge
                    tone={s.state === 'listed' || s.state === 'not_listed' ? 'neutral' : 'danger'}
                  >
                    {t(`review.states.${s.state}`)}
                  </Badge>
                </span>
              </li>
            ))}
          </ul>
        </div>
      ) : null}
      {a.mine ? (
        <p className="rounded-xl bg-slate-100 px-3 py-2 text-sm">{t('review.own')}</p>
      ) : (
        <div className="grid items-start gap-4 lg:grid-cols-2">
          {removed || a.codes_left === 0 ? (
            <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">
              {t(removed ? 'review.removedNoApprove' : 'review.codeLocked')}
            </p>
          ) : (
            <details className="rounded-2xl border border-brand-100 bg-white">
              <summary className="flex min-h-12 cursor-pointer items-center px-4 font-semibold text-brand-800">
                {t('review.approve')}
              </summary>
              <ActionForm
                action={approveApplication}
                errors={errors}
                hidden={{ applicationId: a.id }}
                submitLabel={t('review.approveSubmit')}
                doneMessage={t('review.approved')}
                infos={{ notListed: t('review.approvedNotListed') }}
                className="space-y-3 border-t border-brand-100 p-4"
              >
                <p className="text-sm font-medium text-ink-900">{t('review.callHint')}</p>
                <SelectField
                  label={t('review.source')}
                  name="source"
                  placeholder={t('form.choose')}
                  options={REGISTRATION_SOURCES.map((s) => ({
                    value: s,
                    label: td(`sources.${s}`),
                  }))}
                />
                <Field
                  label={t('review.licenceSource')}
                  hint={t('review.licenceSourceHint')}
                  name="licenceSource"
                  required
                  minLength={3}
                  maxLength={300}
                  autoComplete="off"
                />
                <Field
                  label={t('review.code')}
                  hint={t('review.codeHint', { name: a.contact_name, left: a.codes_left })}
                  name="code"
                  required
                  inputMode="numeric"
                  pattern="[0-9 ]{6,8}"
                  maxLength={8}
                  autoComplete="off"
                />
                <label className={tick}>
                  <input
                    type="checkbox"
                    name="positionOk"
                    value="yes"
                    required
                    className="mt-1 h-5 w-5 shrink-0"
                  />
                  {t('review.positionOk')}
                </label>
                <label className={tick}>
                  <input
                    type="checkbox"
                    name="detailsOk"
                    value="yes"
                    required
                    className="mt-1 h-5 w-5 shrink-0"
                  />
                  {t('review.detailsOk')}
                </label>
                {a.similar.length > 0 ? (
                  <label className={tick}>
                    <input
                      type="checkbox"
                      name="differentOk"
                      value="yes"
                      required
                      className="mt-1 h-5 w-5 shrink-0"
                    />
                    {t('review.differentOk')}
                  </label>
                ) : null}
              </ActionForm>
            </details>
          )}
          <details className="rounded-2xl border border-brand-100 bg-white">
            <summary className="flex min-h-12 cursor-pointer items-center px-4 font-semibold text-red-800">
              {t('review.refuse')}
            </summary>
            <ActionForm
              action={refuseApplication}
              errors={errors}
              hidden={{ applicationId: a.id }}
              tone="danger"
              submitLabel={t('review.refuseSubmit')}
              doneMessage={t('review.refused')}
              className="space-y-3 border-t border-brand-100 p-4"
            >
              <SelectField
                label={t('review.reason')}
                name="refusal"
                placeholder={t('form.choose')}
                options={REGISTRATION_REFUSALS.map((r) => ({
                  value: r,
                  label: t(`refusals.${r}`),
                }))}
              />
            </ActionForm>
          </details>
        </div>
      )}
    </Card>
  );
}

/** Facilities asking to join, checked by a platform admin who did not send the application (four eyes, 0051). */
export default async function FacilityApplicationsPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const { roles } = await requireArea('admin', locale);
  if (!roles.includes('platform_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('register');
  const format = await getFormatter();
  const errors = (await getMessages()).register.errors;
  const queue = await loadApplicationQueue();
  return (
    <>
      <PageHeader title={t('review.title')} intro={t('review.intro')} icon="building" />
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-5 lg:py-8">
        {queue === null ? (
          // A failed read must not look like "nothing to check".
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">
            {t('review.unavailable')}
          </p>
        ) : queue.pending.length === 0 ? (
          <EmptyState icon="check" title={t('review.none')} />
        ) : (
          <>
            <p className="text-sm text-ink-700">{t('review.count', { count: queue.total })}</p>
            <ul className="space-y-5">
              {queue.pending.map((a) => (
                <Application key={a.id} a={a} errors={errors} />
              ))}
            </ul>
          </>
        )}
        {queue && queue.recent.length > 0 ? (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-brand-950">{t('review.recent')}</h2>
            <ul className="space-y-2">
              {queue.recent.map((r) => {
                const about = {
                  date: format.dateTime(new Date(r.decided_at), {
                    dateStyle: 'medium',
                    timeZone: TIME_ZONE,
                  }),
                  who: r.decided_by_name ?? t('review.someone'),
                };
                return (
                  <li
                    key={r.id}
                    className="rounded-xl border border-brand-100 bg-white p-3 text-sm"
                  >
                    <span className="font-medium">{[r.name, r.town].join(' · ')}</span>
                    <span className="block text-ink-600">
                      {r.status === 'refused' && r.refusal
                        ? t('review.recentRefused', {
                            ...about,
                            reason: t(`refusals.${r.refusal}`),
                          })
                        : t('review.recentApproved', about)}
                    </span>
                  </li>
                );
              })}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
}
