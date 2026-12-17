'use client';

import { useFormatter, useTranslations } from 'next-intl';
import { useEffect, useRef, useState } from 'react';

import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { SPECIALTIES } from '@/lib/credentialing/rules';
import { requestAppointment, rescheduleAppointment } from '@/lib/scheduling/actions';
import { type Channel, groupByDay, TIME_ZONE } from '@/lib/scheduling/rules';

import { CHANNEL_ICON } from './channelIcon';
import { SchedForm } from './SchedForm';

export interface SlotRow {
  slot_id: string;
  starts_at: string;
  ends_at: string;
  channel: Channel;
  connectivity: 'video_call' | 'phone_call' | 'messages' | 'none';
  practitioner_id: string;
  practitioner_name: string | null;
  organization_name: string;
  location_name: string | null;
  price_xaf: number | null;
  price_source: 'free_remote' | 'facility_approved' | null;
  price_updated_at: string | null;
  /** From the facility-approved role (0050); null when none was given. */
  specialty_code: string | null;
}

export interface BookFor {
  patientId: string;
  label: string;
}

/** Pick a slot, see its price with its source and date (RULE-08), choose who it is for, then send the request. */
export function BookingPanel({
  slots,
  bookFor,
  moves,
  initial = null,
}: {
  slots: SlotRow[];
  bookFor: BookFor[];
  /** The appointment this request would take the place of, and its start. */
  moves?: { appointmentId: string; startsAt: string };
  /** A time already chosen on the clinician's card. */
  initial?: string | null;
}) {
  const t = useTranslations('scheduling');
  const tc = useTranslations('credentialing');
  const format = useFormatter();
  const [chosen, setChosen] = useState<SlotRow | null>(
    () => slots.find((s) => s.slot_id === initial) ?? null,
  );
  const chosenSpecialty = SPECIALTIES.find((code) => code === chosen?.specialty_code);
  const details = useRef<HTMLElement>(null);
  // On a phone the details are below the list: bring them into view when a time is chosen.
  useEffect(() => {
    if (chosen && window.matchMedia('(max-width: 1023px)').matches)
      details.current?.scrollIntoView({ block: 'start' });
  }, [chosen]);
  useEffect(() => {
    if (initial) details.current?.focus({ preventScroll: true });
  }, [initial]);
  const [sent, setSent] = useState<string | null>(null);
  // With several people, nobody is chosen in advance: the person must pick (wrong-patient risk).
  const [patientId, setPatientId] = useState(bookFor.length === 1 ? bookFor[0]!.patientId : '');
  const chosenFor = bookFor.find((b) => b.patientId === patientId);
  const time = (iso: string) =>
    format.dateTime(new Date(iso), { timeStyle: 'short', timeZone: TIME_ZONE });
  const day = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'full', timeZone: TIME_ZONE });

  if (sent) {
    return (
      <div className="rounded-2xl border border-brand-200 bg-brand-50 p-6">
        <p className="flex items-center gap-2 font-semibold text-brand-900">
          <Icon name="check" />
          {t('book.sentFor', { name: sent })}
        </p>
        <p className="mt-2 text-sm text-brand-900">
          {moves ? t('move.sentText') : t('book.sentText')}
        </p>
        <Link
          href="/patient/appointments"
          className="mt-4 inline-block font-semibold text-brand-700 hover:underline"
        >
          {t('appointments.title')}
        </Link>
      </div>
    );
  }

  return (
    <div className="grid gap-6 lg:grid-cols-[1fr_380px]">
      <div className="space-y-6">
        {groupByDay(slots).map(([key, rows]) => (
          <section key={key} aria-label={day(rows[0]!.starts_at)}>
            <h3 className="text-base font-extrabold text-brand-950 first-letter:uppercase">
              {day(rows[0]!.starts_at)}
            </h3>
            <ul className="mt-3 grid grid-cols-2 gap-2 sm:grid-cols-3 xl:grid-cols-4">
              {rows.map((s) => {
                const active = chosen?.slot_id === s.slot_id;
                return (
                  <li key={s.slot_id}>
                    <button
                      type="button"
                      onClick={() => setChosen(s)}
                      aria-pressed={active}
                      className={`flex min-h-16 w-full flex-col items-start justify-center rounded-2xl border px-3.5 py-2 text-left transition ${
                        active
                          ? 'border-brand-700 bg-brand-300 text-brand-950'
                          : 'border-brand-100 bg-white hover:border-brand-400 hover:bg-brand-50'
                      }`}
                    >
                      <span className="flex items-center gap-1.5 font-extrabold tabular-nums">
                        <Icon name={CHANNEL_ICON[s.channel]} className="h-4 w-4" />
                        {time(s.starts_at)}
                      </span>
                      <span
                        className={`truncate max-w-full text-xs ${active ? 'text-brand-950' : 'text-ink-600'}`}
                      >
                        {s.practitioner_name ?? t('book.clinician')}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          </section>
        ))}
      </div>

      <aside
        ref={details}
        tabIndex={-1}
        className="scroll-mt-20 outline-none lg:sticky lg:top-24 lg:self-start"
      >
        <div className="rounded-3xl bg-white p-5 shadow-lift ring-1 ring-brand-100/70">
          {chosen ? (
            <div className="space-y-4">
              {moves ? (
                <p className="text-sm text-ink-600">
                  {t('move.instead', { when: `${day(moves.startsAt)}, ${time(moves.startsAt)}` })}
                </p>
              ) : null}
              <div>
                <p className="text-sm text-ink-600">{day(chosen.starts_at)}</p>
                <p className="text-3xl font-extrabold tracking-tight text-brand-950 tabular-nums">
                  {t('book.range', { from: time(chosen.starts_at), to: time(chosen.ends_at) })}
                </p>
              </div>
              <dl className="space-y-2 text-sm">
                <div className="flex gap-2">
                  <dt className="sr-only">{t('book.clinician')}</dt>
                  <Icon name="stethoscope" className="h-5 w-5 text-brand-700" />
                  <dd>
                    {chosen.practitioner_name ?? t('book.clinician')}
                    {chosenSpecialty ? (
                      <span className="block text-ink-600">
                        {t('book.search.declared', {
                          specialty: tc(`specialties.${chosenSpecialty}`),
                        })}
                      </span>
                    ) : null}
                  </dd>
                </div>
                <div className="flex gap-2">
                  <dt className="sr-only">{t('book.place')}</dt>
                  <Icon name="building" className="h-5 w-5 text-brand-700" />
                  <dd>
                    {chosen.organization_name}
                    {chosen.location_name ? ` · ${chosen.location_name}` : ''}
                  </dd>
                </div>
                <div className="flex gap-2">
                  <dt className="sr-only">{t('book.channel')}</dt>
                  <Icon name={CHANNEL_ICON[chosen.channel]} className="h-5 w-5 text-brand-700" />
                  <dd>
                    {t(`channel.${chosen.channel}`)}
                    {chosen.connectivity !== 'none' ? (
                      <span className="block text-ink-600">
                        {t(`connectivity.${chosen.connectivity}`)}
                      </span>
                    ) : null}
                  </dd>
                </div>
              </dl>
              <div className="rounded-xl bg-surface-muted p-3 text-sm">
                <p className="font-semibold">
                  {chosen.price_source === 'free_remote'
                    ? t('price.free')
                    : chosen.price_xaf === null
                      ? t('price.askFacility')
                      : t('price.amount', { amount: format.number(chosen.price_xaf) })}
                </p>
                <p className="mt-1 text-ink-600">
                  {chosen.price_source === 'free_remote'
                    ? t('price.freeSource')
                    : chosen.price_source === 'facility_approved' && chosen.price_updated_at
                      ? t('price.source', {
                          date: format.dateTime(new Date(chosen.price_updated_at), {
                            dateStyle: 'medium',
                            timeZone: TIME_ZONE,
                          }),
                        })
                      : t('price.noSource')}
                </p>
              </div>
              {bookFor.length === 0 ? (
                <p className="text-sm text-ink-600">{t('book.noPatient')}</p>
              ) : (
                <SchedForm
                  // New ids for every slot and every person: a key is never reused for a different request.
                  key={`${chosen.slot_id}:${patientId}`}
                  action={async (prev, form) => {
                    const result = await (moves ? rescheduleAppointment : requestAppointment)(
                      prev,
                      form,
                    );
                    if (result.done) setSent(chosenFor?.label ?? '');
                    return result;
                  }}
                  submitLabel={moves ? t('move.submit') : t('book.submit')}
                  ids={['appointmentId', 'idempotencyKey']}
                  tone="primary"
                  hidden={{
                    slotId: chosen.slot_id,
                    ...(moves ? { replacedId: moves.appointmentId } : {}),
                    price: chosen.price_xaf === null ? '' : String(chosen.price_xaf),
                  }}
                >
                  <input type="hidden" name="patientId" value={patientId} />
                  {bookFor.length > 1 ? (
                    <label className="block">
                      <span className="text-sm font-medium">{t('book.forWhom')}</span>
                      <select
                        required
                        value={patientId}
                        onChange={(e) => setPatientId(e.target.value)}
                        className="mt-1 block min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3"
                      >
                        <option value="" disabled>
                          {t('book.choosePerson')}
                        </option>
                        {bookFor.map((b) => (
                          <option key={b.patientId} value={b.patientId}>
                            {b.label}
                          </option>
                        ))}
                      </select>
                    </label>
                  ) : null}
                  {chosenFor ? (
                    <p className="rounded-xl bg-brand-50 px-3 py-2 text-sm font-semibold text-brand-900">
                      {t('book.for', { name: chosenFor.label })}
                    </p>
                  ) : null}
                  <p className="text-xs text-ink-600">
                    {moves ? t('move.note') : t('book.confirmNote')}
                  </p>
                </SchedForm>
              )}
            </div>
          ) : (
            <div className="text-center text-ink-600">
              <Icon name="calendar" className="mx-auto h-8 w-8 text-ink-400" />
              <p className="mt-2 text-sm">{t('book.pick')}</p>
            </div>
          )}
          <p className="mt-4 flex gap-2 rounded-xl bg-accent-50 p-3 text-xs font-medium text-accent-700">
            <Icon name="alert" className="h-4 w-4 shrink-0" />
            {t('book.emergency')}
          </p>
        </div>
      </aside>
    </div>
  );
}
