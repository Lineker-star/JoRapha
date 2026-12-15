import { DAYS } from '@jorapha/domain';
import { getFormatter, getMessages, getTranslations } from 'next-intl/server';

import { PlaceForm } from '@/components/facility/PlaceForm';
import { ActionForm } from '@/components/ui/ActionForm';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { Link, redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { closePlace, withdrawPlaceChange } from '@/lib/facility/actions';
import { loadFacilityPlaces } from '@/lib/facility/load';
import { checkState, dayText, type FacilityPlace } from '@/lib/facility/profile';
import { myAdminFacilities } from '@/lib/scheduling/facilities';
import { TIME_ZONE } from '@/lib/scheduling/rules';

async function Place({ place, errors }: { place: FacilityPlace; errors: Record<string, string> }) {
  const t = await getTranslations('places');
  const td = await getTranslations('directory');
  const format = await getFormatter();
  const day = (at: string) =>
    format.dateTime(new Date(at), { dateStyle: 'medium', timeZone: TIME_ZONE });
  const words = { closed: td('closed'), allDay: t('allDay'), notGiven: td('notGiven') };
  const check = checkState(place.check_expires_at);
  const pending = place.pending;
  const last = place.last_decision;
  return (
    <Card as="li" className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-semibold text-ink-900">{place.name}</h3>
          <p className="text-sm text-ink-600">
            {[place.kind ? td(`types.${place.kind}`) : null, place.region]
              .filter(Boolean)
              .join(' · ')}
          </p>
        </div>
        {place.removed ? (
          <Badge tone="danger">{t('state.removed')}</Badge>
        ) : place.status === 'suspended' ? (
          <Badge tone="danger">{t('state.closed')}</Badge>
        ) : place.listed ? (
          <Badge tone="brand">{t('state.listed')}</Badge>
        ) : (
          <Badge tone="warning">{t('state.notListed')}</Badge>
        )}
      </div>

      {place.checked_at && place.check_source && place.check_expires_at ? (
        <p className="text-sm text-ink-700">
          {t('checked', {
            date: day(place.checked_at),
            source: td(`sources.${place.check_source}`),
            until: day(place.check_expires_at),
          })}
        </p>
      ) : (
        <p className="text-sm text-ink-700">{t('neverChecked')}</p>
      )}
      {check === 'soon' && !pending ? (
        <p
          role="alert"
          className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-950"
        >
          {t('checkSoon', { date: day(place.check_expires_at ?? '') })}
        </p>
      ) : null}
      {check === 'ended' && !pending ? (
        <p
          role="alert"
          className="rounded-xl bg-amber-50 px-3 py-2 text-sm font-medium text-amber-950"
        >
          {t('checkEnded')}
        </p>
      ) : null}
      {place.removed ? <p className="text-sm text-red-900">{t('removedText')}</p> : null}
      {place.status === 'suspended' ? (
        <p className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">{t('closedText')}</p>
      ) : null}
      {!place.listed && !place.removed && place.lat === null ? (
        <p className="text-sm text-amber-900">{t('noPosition')}</p>
      ) : null}

      <dl className="grid gap-x-4 gap-y-2 text-sm sm:grid-cols-[10rem_1fr]">
        <dt className="font-medium text-ink-600">{t('fields.phone')}</dt>
        <dd>{place.phone ?? td('noPhone')}</dd>
        <dt className="font-medium text-ink-600">{t('fields.address')}</dt>
        <dd>{[place.address, place.town].filter(Boolean).join(', ') || td('notGiven')}</dd>
        <dt className="font-medium text-ink-600">{t('fields.position')}</dt>
        <dd>
          {place.lat !== null && place.lng !== null
            ? [place.lat, place.lng].join(', ')
            : td('notGiven')}
        </dd>
        <dt className="font-medium text-ink-600">{t('fields.services')}</dt>
        <dd>
          {place.services.length > 0
            ? place.services.map((s) => td(`services.${s}`)).join(', ')
            : td('noServices')}
        </dd>
      </dl>
      <p className="text-sm text-ink-600">
        {t.rich('servicesHint', {
          link: (chunks) => (
            <Link href="/account/support" className="font-medium text-brand-700 underline">
              {chunks}
            </Link>
          ),
        })}
      </p>

      <div>
        <p className="text-sm font-semibold text-ink-900">{td('hours')}</p>
        {place.hours ? (
          <dl className="mt-1 grid grid-cols-2 gap-1 text-sm sm:max-w-md">
            {DAYS.map((d) => (
              <div key={d} className="contents">
                <dt>{td(`days.${d}`)}</dt>
                <dd>{dayText(place.hours, d, words)}</dd>
              </div>
            ))}
          </dl>
        ) : (
          <p className="text-sm text-ink-600">{td('noHours')}</p>
        )}
        {place.hours && place.hours_updated_at && place.hours_source ? (
          <p className="mt-1 text-xs text-ink-600">
            {td('web.hoursUpdated', {
              date: day(place.hours_updated_at),
              source: td(`sources.${place.hours_source}`),
            })}
          </p>
        ) : null}
      </div>

      {pending ? (
        <div className="space-y-2 rounded-xl border border-amber-200 bg-amber-50 p-3 text-sm text-amber-950">
          <p className="font-semibold">{t('pending.title')}</p>
          <p>
            {t('pending.text', {
              date: day(pending.submitted_at),
              who: pending.submitted_by_me ? t('you') : (pending.submitted_by_name ?? t('someone')),
            })}
          </p>
          <p>
            {pending.changes.length > 0
              ? t('pending.changes', {
                  list: pending.changes.map((c) => t(`changes.${c}`)).join(', '),
                })
              : t('pending.confirmation')}
          </p>
          <ActionForm
            action={withdrawPlaceChange}
            errors={errors}
            hidden={{ changeId: pending.id }}
            submitLabel={t('pending.withdraw')}
            tone="secondary"
          />
        </div>
      ) : null}
      {last && !pending ? (
        <p className="text-sm text-ink-700">
          {last.status === 'refused' && last.refusal
            ? t('last.refused', {
                date: day(last.decided_at ?? last.submitted_at),
                reason: t(`refusals.${last.refusal}`),
              })
            : t(`last.${last.status === 'approved' ? 'approved' : 'withdrawn'}`, {
                date: day(last.decided_at ?? last.submitted_at),
              })}
        </p>
      ) : null}
      {place.status === 'active' ? (
        <details className="rounded-2xl border border-red-200 bg-white">
          <summary className="flex min-h-12 cursor-pointer items-center px-4 font-semibold text-red-800">
            {t('close.open')}
          </summary>
          <ActionForm
            action={closePlace}
            errors={errors}
            hidden={{ placeId: place.id }}
            tone="danger"
            submitLabel={t('close.submit')}
            doneMessage={t('close.done')}
            infos={{ nobodyTold: t('close.nobodyTold') }}
            className="space-y-3 border-t border-red-100 p-4"
          >
            <p className="text-sm text-ink-700">{t('close.text')}</p>
            <label className="flex min-h-12 items-start gap-3 text-sm">
              <input type="checkbox" name="confirm" value="yes" required className="mt-1 h-5 w-5" />
              {t('close.confirm')}
            </label>
          </ActionForm>
        </details>
      ) : null}
      {!pending && place.status !== 'inactive' ? (
        <details className="rounded-2xl border border-slate-200/80 bg-white">
          <summary className="flex min-h-12 cursor-pointer items-center px-4 font-semibold text-brand-800">
            {t('form.open')}
          </summary>
          <PlaceForm place={place} errors={errors} />
        </details>
      ) : null}
    </Card>
  );
}

/** Facility profile: details and places as patients see them, and proposals to change them (four eyes). */
export default async function FacilityProfilePage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const { userId, roles } = await requireArea('facility', locale);
  if (!roles.includes('facility_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('places');
  const td = await getTranslations('directory');
  const errors = (await getMessages()).places.errors;
  const facilities = await myAdminFacilities(userId ?? '');
  const lists = await Promise.all(facilities.map((f) => loadFacilityPlaces(f.id)));
  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} icon="building" />
      <div className="mx-auto max-w-4xl space-y-8 px-4 py-5 lg:py-8">
        {facilities.length === 0 ? <EmptyState icon="building" title={t('noFacility')} /> : null}
        {facilities.map((f, i) => {
          const data = lists[i] ?? null;
          return (
            <section key={f.id} aria-labelledby={`f-${f.id}`} className="space-y-4">
              <div>
                <h2 id={`f-${f.id}`} className="text-xl font-semibold text-ink-900">
                  {f.name}
                </h2>
                {data ? (
                  <p className="text-sm text-ink-600">
                    {[
                      t(
                        `verification.${data.organization.verification_status === 'verified' ? 'verified' : 'other'}`,
                      ),
                      data.organization.phone
                        ? t('mainPhone', { phone: data.organization.phone })
                        : td('noPhone'),
                    ].join(' · ')}
                  </p>
                ) : null}
              </div>
              {data === null ? (
                // A failed read must not look like a facility without places.
                <p role="alert" className="rounded-xl bg-red-50 px-3 py-2 text-sm text-red-900">
                  {t('unavailable')}
                </p>
              ) : data.places.length === 0 ? (
                <EmptyState icon="mapPin" title={t('noPlaces')} />
              ) : (
                <ul className="space-y-4">
                  {data.places.map((p) => (
                    <Place key={p.id} place={p} errors={errors} />
                  ))}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
