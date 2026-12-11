import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { Badge, EmptyState } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import {
  asPrescriptionStatus,
  asReferralStatus,
  asRoute,
  asUrgency,
  formatVerificationCode,
  type PatientReferral,
  type Prescription,
  referralTone,
  type StaffReferral,
  stepsFor,
} from '@/lib/orders/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';

import { CancelPrescriptionForm, ReferralStepForm } from './OrderForms';
import { PatientIdentity } from './PatientIdentity';

function medicineName(code: Prescription['code'], locale: string): string {
  if (!code) return '';
  return locale === 'fr' ? code.display_fr : code.display_en;
}

/**
 * Prescriptions of one patient. Clinicians see the allergy override flag and may cancel their own active ones;
 * everyone who may read them can open the printable copy with its QR code.
 */
export async function PrescriptionList({
  prescriptions,
  mode,
  encounterId,
}: {
  prescriptions: readonly Prescription[];
  mode: 'clinician' | 'patient';
  encounterId?: string | undefined;
}) {
  const t = await getTranslations('clinical');
  const format = await getFormatter();
  const locale = await getLocale();
  if (prescriptions.length === 0) {
    return <EmptyState icon="file" title={t('orders.prescriptions.none')} />;
  }
  return (
    <ul className="space-y-3">
      {prescriptions.map((p) => (
        <li
          key={p.id}
          className={`rounded-xl border p-4 ${p.valid ? 'border-slate-200 bg-white' : 'border-slate-200 bg-slate-50'}`}
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <p className="text-lg font-bold text-ink-900">{medicineName(p.code, locale)}</p>
            <Badge tone={p.valid ? 'brand' : p.status === 'cancelled' ? 'danger' : 'neutral'}>
              {t(`orders.prescriptionStatus.${asPrescriptionStatus(p.status)}`)}
            </Badge>
          </div>
          <p className="mt-1 text-ink-800">
            {t('orders.prescriptions.line', {
              dose: p.dose,
              route: t(`orders.route.${asRoute(p.route)}`),
              frequency: p.frequency,
              days: p.duration_days,
            })}
          </p>
          <p className="text-sm text-ink-700">
            {t('orders.prescriptions.quantity', { quantity: p.quantity, unit: p.quantity_unit })}
          </p>
          {p.instructions ? <p className="mt-1 text-ink-800">{p.instructions}</p> : null}
          {mode === 'clinician' && p.allergy_override ? (
            <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-red-800">
              <Icon name="alert" className="h-4 w-4" />
              {t('orders.prescriptions.overridden')}
            </p>
          ) : null}
          {p.status === 'cancelled' ? (
            <p
              role="note"
              className="mt-2 rounded-lg bg-red-50 px-3 py-2 font-semibold text-red-900"
            >
              {t('orders.prescriptions.cancelledNotice')}
            </p>
          ) : null}
          {p.status_reason ? (
            <p className="mt-1 text-sm text-ink-700">
              {t('orders.prescriptions.because', { reason: p.status_reason })}
            </p>
          ) : null}
          {p.valid ? (
            <p className="mt-1 text-sm text-ink-700">
              {t('orders.prescriptions.validUntil', {
                when: format.dateTime(new Date(`${p.valid_until}T12:00:00Z`), {
                  dateStyle: 'medium',
                }),
              })}
            </p>
          ) : null}
          <p className="mt-2 text-sm text-ink-600">
            {t('orders.prescriptions.by', {
              who: p.prescriber ?? t('orders.unknown'),
              when: format.dateTime(new Date(p.created_at), {
                dateStyle: 'medium',
                timeZone: TIME_ZONE,
              }),
            })}
            {' · '}
            {t('orders.prescriptions.code', { code: formatVerificationCode(p.verification_code) })}
          </p>
          <div className="mt-3 flex flex-wrap items-start gap-3">
            <Link
              href={`/prescriptions/${p.id}`}
              className="inline-flex min-h-12 items-center gap-2 font-semibold text-brand-700 underline"
            >
              <Icon name="download" className="h-4 w-4" />
              {t('orders.prescriptions.print')}
            </Link>
          </div>
          {mode === 'clinician' && p.mine && p.status === 'active' ? (
            <details className="mt-2">
              <summary className="inline-flex min-h-12 cursor-pointer items-center text-sm font-semibold text-red-800">
                {t('orders.prescriptions.cancel')}
              </summary>
              <div className="mt-2 rounded-xl border border-red-200 bg-red-50/50 p-4">
                <CancelPrescriptionForm prescriptionId={p.id} encounterId={encounterId} />
              </div>
            </details>
          ) : null}
        </li>
      ))}
    </ul>
  );
}

/**
 * One referral for staff: who the patient is (name, birth date, JoRapha ID), urgency first, then the reason and, for
 * clinicians only, the clinical summary and outcome. The buttons are the steps this side may take now.
 */
export async function StaffReferralCard({
  referral: r,
  side,
  encounterId,
}: {
  referral: StaffReferral;
  side: 'referrer' | 'receiver';
  encounterId?: string | undefined;
}) {
  const t = await getTranslations('clinical');
  const format = await getFormatter();
  const when = (v: string) =>
    format.dateTime(new Date(v), { dateStyle: 'medium', timeStyle: 'short', timeZone: TIME_ZONE });
  const steps = stepsFor(r.status, side, r.can_record_outcome, r.urgency);
  const urgent = r.urgency !== 'routine';
  return (
    <article
      className={`rounded-2xl border bg-white p-5 shadow-card ${
        r.urgency === 'emergency'
          ? 'border-2 border-red-600'
          : urgent
            ? 'border-2 border-amber-500'
            : 'border-slate-200'
      }`}
    >
      <div className="flex flex-wrap items-center gap-2">
        <Badge tone={r.urgency === 'emergency' ? 'danger' : urgent ? 'warning' : 'neutral'}>
          {t(`orders.urgency.${asUrgency(r.urgency)}`)}
        </Badge>
        <Badge tone={referralTone(r.status)}>
          {t(`orders.status.${asReferralStatus(r.status)}`)}
        </Badge>
      </div>
      {r.overdue ? (
        <p role="alert" className="mt-2 flex items-center gap-2 font-bold text-red-800">
          <Icon name="alert" className="h-5 w-5" />
          {t('orders.referral.overdue')}
        </p>
      ) : null}
      <PatientIdentity person={r.patient} className="mt-2" />
      {side === 'receiver' &&
      !r.can_record_outcome &&
      r.urgency !== 'routine' &&
      r.status === 'sent' ? (
        <p className="mt-2 rounded-lg bg-amber-50 px-3 py-2 text-sm font-semibold text-amber-900">
          {t('orders.referral.adminUrgent')}
        </p>
      ) : null}
      <dl className="mt-3 grid gap-x-6 gap-y-2 text-sm sm:grid-cols-2">
        <div>
          <dt className="font-semibold text-ink-900">{t('orders.referral.from')}</dt>
          <dd className="text-ink-800">
            {r.referrer ?? t('orders.unknown')}
            {' · '}
            {r.from_organization ?? ''}
          </dd>
        </div>
        <div>
          <dt className="font-semibold text-ink-900">{t('orders.referral.to')}</dt>
          <dd className="text-ink-800">{r.to_organization ?? ''}</dd>
        </div>
        <div className="sm:col-span-2">
          <dt className="font-semibold text-ink-900">{t('orders.referral.reason')}</dt>
          <dd className="text-ink-800">{r.reason}</dd>
        </div>
        {r.shows_clinical && r.clinical_summary ? (
          <div className="sm:col-span-2">
            <dt className="font-semibold text-ink-900">{t('orders.referral.summary')}</dt>
            <dd className="whitespace-pre-line text-ink-800">{r.clinical_summary}</dd>
          </div>
        ) : null}
        {!r.shows_clinical ? (
          <p className="text-sm text-ink-600 sm:col-span-2">{t('orders.referral.adminView')}</p>
        ) : null}
        {r.patient_instructions ? (
          <div className="sm:col-span-2">
            <dt className="font-semibold text-ink-900">{t('orders.referral.instructions')}</dt>
            <dd className="text-ink-800">{r.patient_instructions}</dd>
          </div>
        ) : null}
        {r.decline_reason ? (
          <div className="sm:col-span-2">
            <dt className="font-semibold text-red-900">{t('orders.referral.declined')}</dt>
            <dd className="text-ink-800">{r.decline_reason}</dd>
          </div>
        ) : null}
        {r.outcome ? (
          <div className="sm:col-span-2">
            <dt className="font-semibold text-ink-900">{t('orders.referral.outcome')}</dt>
            <dd className="whitespace-pre-line text-ink-800">{r.outcome}</dd>
          </div>
        ) : null}
      </dl>
      <p className="mt-3 text-sm text-ink-600">
        {r.sent_at
          ? t('orders.referral.sentAt', { when: when(r.sent_at) })
          : t('orders.referral.notSent')}
        {' · '}
        {t('orders.referral.changedAt', { when: when(r.status_changed_at) })}
        {r.expires_at && (r.status === 'sent' || r.status === 'accepted')
          ? ` · ${t('orders.referral.expiresAt', { when: when(r.expires_at) })}`
          : null}
      </p>
      {steps.length ? (
        <div className="mt-4 flex flex-wrap items-start gap-3">
          {steps.map((s) => (
            <ReferralStepForm key={s} referralId={r.id} step={s} encounterId={encounterId} />
          ))}
        </div>
      ) : null}
    </article>
  );
}

/** The patient's referrals in plain words: where to go, what to do, and every change of status with its date. */
export async function PatientReferralList({
  referrals,
}: {
  referrals: readonly PatientReferral[];
}) {
  const t = await getTranslations('clinical');
  const format = await getFormatter();
  if (referrals.length === 0) {
    return <EmptyState icon="arrowRight" title={t('orders.patientReferrals.none')} />;
  }
  return (
    <>
      <p className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm font-medium text-amber-900">
        {t('orders.patientReferrals.notEmergency')}
      </p>
      <ul className="space-y-3">
        {referrals.map((r) => (
          <li key={r.id} className="rounded-xl border border-slate-200 bg-white p-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
              <p className="text-lg font-bold text-ink-900">
                {t('orders.patientReferrals.to', { place: r.to_organization ?? '' })}
              </p>
              <Badge tone={referralTone(r.status)}>
                {t(`orders.patientStatus.${asReferralStatus(r.status)}`)}
              </Badge>
            </div>
            <p className="mt-1 text-ink-800">
              {t('orders.patientReferrals.why', { reason: r.reason })}
            </p>
            {r.urgency === 'urgent' || r.urgency === 'emergency' ? (
              <p className="mt-1 font-semibold text-red-800">
                {t(`orders.patientReferrals.urgency.${r.urgency}`)}
              </p>
            ) : null}
            {r.patient_instructions ? (
              <p className="mt-2 rounded-lg bg-brand-50 px-3 py-2 text-ink-900">
                {r.patient_instructions}
              </p>
            ) : null}
            <p className="mt-2 text-sm text-ink-600">
              {t('orders.patientReferrals.by', {
                who: r.referrer ?? t('orders.unknown'),
                place: r.from_organization ?? '',
              })}
            </p>
            {r.events.length ? (
              <ol className="mt-3 space-y-1 border-l-2 border-brand-200 pl-4 text-sm">
                {r.events.map((e, i) => (
                  <li key={`${e.to_status}-${String(i)}`} className="text-ink-800">
                    {format.dateTime(new Date(e.at), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: TIME_ZONE,
                    })}
                    {' — '}
                    {t(`orders.patientStatus.${asReferralStatus(e.to_status)}`)}
                  </li>
                ))}
              </ol>
            ) : null}
          </li>
        ))}
      </ul>
    </>
  );
}
