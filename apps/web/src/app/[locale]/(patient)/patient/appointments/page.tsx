import { getFormatter, getTranslations } from 'next-intl/server';

import { PayPanel } from '@/components/billing/PayPanel';
import { AddToCalendar } from '@/components/scheduling/AddToCalendar';
import { AppointmentCard } from '@/components/scheduling/AppointmentCard';
import { CancelForm } from '@/components/scheduling/CancelForm';
import { RemoteLinks } from '@/components/teleconsult/RemoteLinks';
import { RefreshOnReturn } from '@/components/shell/RefreshOnReturn';
import { buttonClass } from '@/components/ui/Button';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';
import { payable, type PaymentRow } from '@/lib/billing/rules';
import { myPatientChoices } from '@/lib/scheduling/load';
import {
  type AppointmentStatus,
  type Channel,
  holdExpired,
  type Move,
  movesSchema,
  type ReasonCode,
  TIME_ZONE,
} from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

interface Row {
  appointment_id: string;
  patient_name: string | null;
  booked_by_me: boolean;
  starts_at: string;
  ends_at: string;
  channel: Channel;
  status: AppointmentStatus;
  reason_code: ReasonCode | null;
  hold_expires_at: string;
  practitioner_name: string | null;
  organization_name: string;
  location_name: string | null;
  price_xaf: number | null;
  price_source: 'free_remote' | 'facility_approved' | null;
  price_accepted_at: string;
  can_cancel: boolean;
}

const ACTIVE: AppointmentStatus[] = ['requested', 'confirmed', 'checked_in', 'in_progress'];

/** My appointments and those of the people I care for: upcoming first, then past ones. */
export default async function MyAppointmentsPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('scheduling');
  const format = await getFormatter();
  const { userId } = await getAuthState();
  const choices = await myPatientChoices(userId ?? '');
  const supabase = await createSupabaseServerClient();
  const results = await Promise.all(
    choices.map((c) =>
      supabase.schema('api').rpc('my_appointments', c.isSelf ? {} : { p_patient_id: c.patientId }),
    ),
  );
  if (results.some((r) => r.error)) throw new Error('could not read the appointments');
  const rows = results.flatMap((r) => r.data as Row[]);
  // Payments ahead (Step 5.4): the latest invoice per appointment, as the server knows it.
  const paid = await Promise.all(
    choices.map((c) =>
      supabase.schema('api').rpc('my_payments', c.isSelf ? {} : { p_patient_id: c.patientId }),
    ),
  );
  const enabled = await supabase.schema('api').rpc('payments_enabled');
  const payments = new Map<string, PaymentRow>();
  for (const p of paid)
    for (const row of p.error ? [] : (p.data as PaymentRow[]))
      if (!payments.has(row.appointment_id)) payments.set(row.appointment_id, row);
  // Requests for another time: shown on both the request and the appointment it would replace.
  const moved = await Promise.all(
    choices.map((c) =>
      supabase.schema('api').rpc('my_reschedules', c.isSelf ? {} : { p_patient_id: c.patientId }),
    ),
  );
  const moves = new Map<string, Move>();
  let movesFailed = false;
  for (const m of moved) {
    const parsed = movesSchema.safeParse(m.data);
    if (m.error || !parsed.success) movesFailed = true;
    for (const row of parsed.success ? parsed.data : []) moves.set(row.appointment_id, row);
  }
  const now = new Date().getTime();
  const asked = new Set(
    rows
      .filter((r) => r.status === 'requested' && !holdExpired(r.status, r.hold_expires_at))
      .map((r) => moves.get(r.appointment_id)?.replaced_appointment_id),
  );
  const short = (iso: string) =>
    format.dateTime(new Date(iso), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: TIME_ZONE,
    });
  const upcoming = rows
    .filter((r) => ACTIVE.includes(r.status) && new Date(r.ends_at).getTime() > now)
    .sort((a, b) => a.starts_at.localeCompare(b.starts_at));
  const past = rows
    .filter((r) => !upcoming.includes(r))
    .sort((a, b) => b.starts_at.localeCompare(a.starts_at))
    .slice(0, 30);
  const when = (iso: string) =>
    format.dateTime(new Date(iso), { dateStyle: 'full', timeZone: TIME_ZONE });
  const price = (r: Row) =>
    r.price_source === 'free_remote'
      ? t('price.free')
      : r.price_xaf === null
        ? t('price.askFacility')
        : t('price.accepted', {
            amount: format.number(r.price_xaf),
            date: format.dateTime(new Date(r.price_accepted_at), {
              dateStyle: 'medium',
              timeZone: TIME_ZONE,
            }),
          });

  const moveLine = (r: Row) => {
    const move = moves.get(r.appointment_id);
    if (r.status === 'requested' && move?.replaced_status === 'confirmed')
      return t('move.replaces', { when: short(move.replaced_starts_at) });
    return asked.has(r.appointment_id) ? t('move.pending') : null;
  };

  const card = (r: Row) => (
    <AppointmentCard
      key={r.appointment_id}
      startsAt={r.starts_at}
      endsAt={r.ends_at}
      status={r.status}
      reasonCode={holdExpired(r.status, r.hold_expires_at) ? 'not_answered' : r.reason_code}
      channel={r.channel}
      title={r.practitioner_name ?? t('book.clinician')}
      lines={[
        when(r.starts_at),
        [r.organization_name, r.location_name].filter(Boolean).join(' · '),
        t('appointments.for', { name: r.patient_name ?? '' }) +
          (r.booked_by_me ? '' : ` · ${t('appointments.bookedByOther')}`),
        price(r),
        r.status === 'requested' && !holdExpired(r.status, r.hold_expires_at)
          ? t('appointments.waiting', {
              time: format.dateTime(new Date(r.hold_expires_at), {
                dateStyle: 'medium',
                timeStyle: 'short',
                timeZone: TIME_ZONE,
              }),
            })
          : null,
        moveLine(r),
      ]}
    >
      <RemoteLinks
        base="/patient/appointments"
        appointmentId={r.appointment_id}
        channel={r.channel}
        status={r.status}
        startsAt={r.starts_at}
        endsAt={r.ends_at}
      />
      {payable(r, now) || payments.has(r.appointment_id) ? (
        <PayPanel
          appointmentId={r.appointment_id}
          payment={payments.get(r.appointment_id) ?? null}
          canPay={enabled.data === true && payable(r, now) && r.can_cancel}
          awaitingClinician={r.status === 'requested'}
        />
      ) : null}
      {r.can_cancel &&
      r.status === 'confirmed' &&
      !movesFailed &&
      !asked.has(r.appointment_id) &&
      !['paid', 'partially_refunded'].includes(payments.get(r.appointment_id)?.status ?? '') ? (
        <Link
          href={`/patient/appointments/${r.appointment_id}/move`}
          className={buttonClass('secondary')}
        >
          {t('move.action')}
        </Link>
      ) : null}
      {/* Not while another time is asked for: the entry would soon be out of date. */}
      {r.status === 'confirmed' &&
      new Date(r.starts_at).getTime() > now &&
      !movesFailed &&
      !asked.has(r.appointment_id) ? (
        <AddToCalendar
          appointmentId={r.appointment_id}
          startsAt={r.starts_at}
          endsAt={r.ends_at}
          when={short(r.starts_at)}
        />
      ) : null}
      {r.can_cancel ? <CancelForm appointmentId={r.appointment_id} /> : null}
    </AppointmentCard>
  );

  return (
    <>
      <RefreshOnReturn />
      <PageHeader
        image="/images/photos/video-patient.webp"
        title={t('appointments.title')}
        intro={t('appointments.intro')}
        icon="calendar"
        actions={
          <Link href="/patient/book" className={buttonClass('primary')}>
            <Icon name="calendar" />
            {t('book.title')}
          </Link>
        }
      />
      <div className="mx-auto max-w-4xl space-y-10 px-4 py-8">
        <p className="text-sm text-ink-600">
          {t('appointments.updated', { time: short(new Date(now).toISOString()) })}
        </p>
        {movesFailed ? (
          <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 font-medium text-amber-900">
            {t('move.unknown')}
          </p>
        ) : null}
        <section aria-labelledby="upcoming" className="space-y-3">
          <h2 id="upcoming" className="text-lg font-semibold">
            {t('appointments.upcoming')}
          </h2>
          {upcoming.length === 0 ? (
            <EmptyState
              icon="calendar"
              title={t('appointments.none')}
              action={
                <Link href="/patient/book" className={buttonClass('primary')}>
                  {t('book.title')}
                </Link>
              }
            />
          ) : (
            <ul className="space-y-3">{upcoming.map(card)}</ul>
          )}
        </section>
        {past.length > 0 ? (
          <section aria-labelledby="past" className="space-y-3">
            <h2 id="past" className="text-lg font-semibold">
              {t('appointments.past')}
            </h2>
            <ul className="space-y-3">{past.map(card)}</ul>
          </section>
        ) : null}
        <p className="flex gap-2 rounded-xl bg-accent-50 p-4 text-sm font-medium text-accent-700">
          <Icon name="alert" className="h-5 w-5 shrink-0" />
          {t('book.emergency')}
        </p>
      </div>
    </>
  );
}
