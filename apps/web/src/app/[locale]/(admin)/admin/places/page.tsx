import { DAYS } from '@jorapha/domain';
import { getFormatter, getMessages, getTranslations } from 'next-intl/server';

import { SelectField } from '@/components/support/Fields';
import { ActionForm } from '@/components/ui/ActionForm';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { approvePlaceChange, refusePlaceChange } from '@/lib/facility/actions';
import { loadPlaceQueue } from '@/lib/facility/load';
import {
  CHECK_SOURCES,
  checkState,
  dayText,
  declarationEnough,
  type PlaceProfile,
  REFUSALS,
  type StaffChange,
} from '@/lib/facility/profile';
import { TIME_ZONE } from '@/lib/scheduling/rules';

type Words = { closed: string; allDay: string; notGiven: string };

const hoursText = (
  hours: PlaceProfile['hours'],
  line: (day: (typeof DAYS)[number], text: string) => string,
  words: Words,
) => (hours ? DAYS.map((d) => line(d, dayText(hours, d, words))) : [words.notGiven]);

/** One proposal: what changes, side by side, and the decision. */
async function Proposal({ c, errors }: { c: StaffChange; errors: Record<string, string> }) {
  const t = await getTranslations('places');
  const td = await getTranslations('directory');
  const format = await getFormatter();
  const when = (at: string) =>
    format.dateTime(new Date(at), { dateStyle: 'medium', timeStyle: 'short', timeZone: TIME_ZONE });
  const words = { closed: td('closed'), allDay: t('allDay'), notGiven: td('notGiven') };
  const line = (d: (typeof DAYS)[number], text: string) =>
    t('dayLine', { day: td(`days.${d}`), hours: text });
  const b = c.before;
  const position = (lat: number | null, lng: number | null) =>
    lat !== null && lng !== null ? [lat, lng].join(', ') : td('notGiven');
  const rows: {
    key: 'phone' | 'address' | 'town' | 'position' | 'hours';
    before: string[];
    after: string[];
  }[] = [
    { key: 'phone', before: [b.phone ?? td('notGiven')], after: [c.phone] },
    { key: 'address', before: [b.address ?? td('notGiven')], after: [c.address] },
    { key: 'town', before: [b.town ?? td('notGiven')], after: [c.town] },
    {
      key: 'position',
      before: [position(b.lat, b.lng)],
      after: [c.changes.includes('position') ? position(c.lat, c.lng) : t('review.samePosition')],
    },
    {
      key: 'hours',
      before: hoursText(b.hours, line, words),
      after: hoursText(c.hours, line, words),
    },
  ];
  const hoursOnly = c.changes.length === 1 && c.changes[0] === 'hours';
  const askPosition =
    (c.changes.includes('address') || c.changes.includes('town')) &&
    !c.changes.includes('position');
  const closed = b.status === 'suspended';
  // The database refuses the facility's word for anything else (clinical review): the list says so first.
  const declared = declarationEnough(c, b, c.state.checked_at);
  const sources = [
    ...(hoursOnly && !closed ? [{ value: 'hours', label: t('review.hoursOnly') }] : []),
    ...CHECK_SOURCES.filter((s) => s !== 'facility_declaration' || declared).map((s) => ({
      value: s,
      label: td(`sources.${s}`),
    })),
  ];
  const ending = checkState(c.state.check_expires_at);
  return (
    <Card as="li" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold text-ink-900">{b.name}</h3>
          <p className="text-sm text-ink-600">
            {[b.organization, b.kind ? td(`types.${b.kind}`) : null, b.region]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {closed ? <Badge tone="danger">{t('review.reopen')}</Badge> : null}
          {ending === 'soon' && c.state.check_expires_at ? (
            <Badge tone="danger">
              {t('review.ending', {
                date: format.dateTime(new Date(c.state.check_expires_at), {
                  dateStyle: 'medium',
                  timeZone: TIME_ZONE,
                }),
              })}
            </Badge>
          ) : null}
          <Badge tone={c.changes.length === 0 ? 'neutral' : 'warning'}>
            {c.changes.length === 0
              ? t('review.confirmation')
              : t('review.changes', { count: c.changes.length })}
          </Badge>
        </div>
      </div>
      <p className="text-sm text-ink-700">
        {t('review.sent', { date: when(c.submitted_at), who: c.submitted_by_name ?? t('someone') })}
      </p>
      <p className="text-sm text-ink-700">
        {[
          c.state.removed
            ? t('state.removed')
            : c.state.listed
              ? t('state.listed')
              : t('state.notListed'),
          c.state.checked_at && c.state.check_source
            ? t('review.lastCheck', {
                date: when(c.state.checked_at),
                source: td(`sources.${c.state.check_source}`),
              })
            : t('neverChecked'),
        ].join(' · ')}
      </p>

      <div className="overflow-x-auto">
        <table className="w-full min-w-[32rem] text-left text-sm">
          <thead>
            <tr className="border-b border-slate-200 text-ink-600">
              <th scope="col" className="py-2 pr-3 font-medium">
                {t('review.detail')}
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                {t('review.before')}
              </th>
              <th scope="col" className="py-2 font-medium">
                {t('review.after')}
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((r) => {
              const changed = c.changes.includes(r.key);
              return (
                <tr
                  key={r.key}
                  className={`border-b border-slate-100 align-top ${changed ? 'bg-amber-50' : ''}`}
                >
                  <th scope="row" className="py-2 pr-3 font-medium">
                    {t(`fields.${r.key}`)}
                    {changed ? (
                      <span className="mt-1 block">
                        <Badge tone="warning">{t('review.changed')}</Badge>
                      </span>
                    ) : null}
                  </th>
                  <td className="py-2 pr-3">
                    {r.before.map((line) => (
                      <span key={line} className="block">
                        {line}
                      </span>
                    ))}
                  </td>
                  <td className={`py-2 ${changed ? 'font-semibold' : ''}`}>
                    {r.after.map((line) => (
                      <span key={line} className="block">
                        {line}
                      </span>
                    ))}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      <p className="text-sm text-ink-600">
        {t('review.services', {
          list:
            b.services.length > 0
              ? b.services.map((s) => td(`services.${s}`)).join(', ')
              : td('noServices'),
        })}
      </p>
      {c.changes.includes('position') && c.lat !== null && c.lng !== null ? (
        <p className="flex flex-wrap gap-x-2 text-sm">
          {c.moved_km !== null ? <span>{t('review.moved', { km: c.moved_km })}</span> : null}
          <a
            href={`https://www.openstreetmap.org/?mlat=${c.lat}&mlon=${c.lng}#map=17/${c.lat}/${c.lng}`}
            target="_blank"
            rel="noreferrer noopener"
            className="font-medium text-brand-700 underline"
          >
            {t('review.map')}
          </a>
        </p>
      ) : null}

      {c.state.removed ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">{t('review.removed')}</p>
      ) : null}
      {!declared ? <p className="text-sm text-ink-700">{t('review.callNeeded')}</p> : null}
      {c.own_facility ? (
        <p className="rounded-xl bg-slate-100 px-3 py-2 text-sm text-ink-800">
          {t('review.ownFacility')}
        </p>
      ) : (
        <div className="grid gap-4 lg:grid-cols-2">
          {c.stale || c.state.removed ? (
            <p
              role="alert"
              className="self-start rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-950"
            >
              {t(c.state.removed ? 'review.removedNoApprove' : 'review.stale')}
            </p>
          ) : (
            <details className="rounded-2xl border border-slate-200/80 bg-white">
              <summary className="flex min-h-12 cursor-pointer items-center px-4 font-semibold text-brand-800">
                {t('review.approve')}
              </summary>
              <ActionForm
                action={approvePlaceChange}
                errors={errors}
                hidden={{ changeId: c.id, version: c.version }}
                submitLabel={t('review.approveSubmit')}
                doneMessage={t('review.approved')}
                className="space-y-3 border-t border-slate-200/70 p-4"
              >
                <SelectField
                  label={t('review.source')}
                  name="source"
                  options={sources}
                  placeholder={t('form.choose')}
                />
                {askPosition ? (
                  <label className="flex min-h-12 items-start gap-3 text-sm">
                    <input
                      type="checkbox"
                      name="positionOk"
                      value="yes"
                      required
                      className="mt-1 h-5 w-5"
                    />
                    {t('review.positionOk')}
                  </label>
                ) : null}
                <label className="flex min-h-12 items-start gap-3 text-sm">
                  <input
                    type="checkbox"
                    name="confirm"
                    value="yes"
                    required
                    className="mt-1 h-5 w-5"
                  />
                  {t(hoursOnly ? 'review.confirmHours' : 'review.confirmAll')}
                </label>
              </ActionForm>
            </details>
          )}
          <details open={c.stale} className="rounded-2xl border border-slate-200/80 bg-white">
            <summary className="flex min-h-12 cursor-pointer items-center px-4 font-semibold text-red-800">
              {t('review.refuse')}
            </summary>
            <ActionForm
              action={refusePlaceChange}
              errors={errors}
              hidden={{ changeId: c.id }}
              tone="danger"
              submitLabel={t('review.refuseSubmit')}
              doneMessage={t('review.refused')}
              className="space-y-3 border-t border-slate-200/70 p-4"
            >
              <SelectField
                label={t('review.reason')}
                name="refusal"
                defaultValue={c.stale ? 'outdated' : ''}
                placeholder={t('form.choose')}
                options={REFUSALS.map((r) => ({ value: r, label: t(`refusals.${r}`) }))}
              />
            </ActionForm>
          </details>
        </div>
      )}
    </Card>
  );
}

/** Changes to facility places, checked by a platform admin who does not work there (four eyes, RULE-08). */
export default async function PlaceChangesPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const { roles } = await requireArea('admin', locale);
  if (!roles.includes('platform_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('places');
  const format = await getFormatter();
  const errors = (await getMessages()).places.errors;
  const queue = await loadPlaceQueue();
  return (
    <>
      <PageHeader title={t('review.title')} intro={t('review.intro')} icon="mapPin" />
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-5 lg:py-8">
        {queue === null ? (
          // A failed read must not look like "nothing to check".
          <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">
            {t('unavailable')}
          </p>
        ) : queue.pending.length === 0 ? (
          <EmptyState icon="check" title={t('review.none')} />
        ) : (
          <>
            <p className="text-sm text-ink-700">{t('review.count', { count: queue.total })}</p>
            <ul className="space-y-5">
              {queue.pending.map((c) => (
                <Proposal key={`${c.id}:${c.version}`} c={c} errors={errors} />
              ))}
            </ul>
          </>
        )}
        {queue && queue.recent.length > 0 ? (
          <section className="space-y-3">
            <h2 className="text-lg font-semibold text-ink-900">{t('review.recent')}</h2>
            <ul className="space-y-2">
              {queue.recent.map((r) => (
                <li key={r.id} className="rounded-xl border border-slate-200 bg-white p-3 text-sm">
                  <span className="font-medium">{[r.place, r.organization].join(' · ')}</span>
                  <span className="block text-ink-600">
                    {r.status === 'refused' && r.refusal
                      ? t('review.recentRefused', {
                          date: format.dateTime(new Date(r.decided_at), {
                            dateStyle: 'medium',
                            timeZone: TIME_ZONE,
                          }),
                          who: r.decided_by_name ?? t('someone'),
                          reason: t(`refusals.${r.refusal}`),
                        })
                      : t('review.recentApproved', {
                          date: format.dateTime(new Date(r.decided_at), {
                            dateStyle: 'medium',
                            timeZone: TIME_ZONE,
                          }),
                          who: r.decided_by_name ?? t('someone'),
                        })}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </div>
    </>
  );
}
