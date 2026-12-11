import { getFormatter, getTranslations } from 'next-intl/server';

import { PatientIdentity } from '@/components/orders/PatientIdentity';
import { PrintButton } from '@/components/orders/PrintButton';
import { QrCode } from '@/components/orders/QrCode';
import { EmptyState } from '@/components/ui/Card';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';
import { loadPrintable } from '@/lib/orders/load';
import { asPrescriptionStatus, asRoute, formatVerificationCode } from '@/lib/orders/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import { publicOrigin } from '@/lib/site';

/**
 * A printable prescription (Step 3.4) for whoever may read the patient's record: the patient, a caregiver with
 * "view record", or the treating clinician. Opening it is audited as a disclosure. The QR code holds only the public
 * verification address, which shows validity, prescriber and date, never the patient or the medicine.
 */
export default async function PrescriptionPrintPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  const locale = await resolveLocaleParam(params);
  const state = await getAuthState();
  if (!state.signedIn) {
    redirect({
      href: '/sign-in?next=' + encodeURIComponent(`/${locale}/prescriptions/${id}`),
      locale,
    });
  }
  const t = await getTranslations('clinical');
  const format = await getFormatter();
  const loaded = await loadPrintable(id);
  if (!loaded.ok) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <EmptyState
          icon="lock"
          title={t('orders.print.notAllowed')}
          text={t('orders.print.notAllowedText')}
        />
      </div>
    );
  }
  const p = loaded.value;
  const verifyUrl = `${await publicOrigin()}/${locale}/verify/${p.verification_code}`;
  const valid = p.valid;
  const medicine = p.code ? (locale === 'fr' ? p.code.display_fr : p.code.display_en) : '';

  return (
    <div className="mx-auto max-w-3xl px-4 py-8 print:max-w-none print:p-0">
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3 print:hidden">
        <p className="text-ink-700">{t('orders.print.intro')}</p>
        <PrintButton label={t('orders.print.print')} />
      </div>
      <article className="rounded-2xl border-2 border-slate-300 bg-white p-6 print:rounded-none print:border-0">
        <header className="flex flex-wrap items-start justify-between gap-4 border-b border-slate-200 pb-4">
          <div>
            <h1 className="text-2xl font-bold text-ink-900">{t('orders.print.title')}</h1>
            <p className="text-ink-800">{p.organization ?? ''}</p>
            <p className="text-ink-800">
              {t('orders.print.prescriber', { who: p.prescriber ?? t('orders.unknown') })}
            </p>
            <p className="text-ink-800">
              {t('orders.print.date', {
                when: format.dateTime(new Date(p.created_at), {
                  dateStyle: 'long',
                  timeZone: TIME_ZONE,
                }),
              })}
            </p>
          </div>
          <div className="text-center">
            <QrCode value={verifyUrl} label={t('orders.print.qrLabel')} />
            <p className="mt-1 font-mono text-lg font-bold tracking-wider text-ink-900">
              {formatVerificationCode(p.verification_code)}
            </p>
          </div>
        </header>

        {!valid ? (
          <p
            role="alert"
            className="mt-4 rounded-lg border-2 border-red-700 bg-red-50 px-4 py-3 text-lg font-bold text-red-900"
          >
            {t('orders.print.notValid', {
              status: t(`orders.prescriptionStatus.${asPrescriptionStatus(p.status)}`),
            })}
          </p>
        ) : null}

        <section className="mt-4">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-600">
            {t('orders.print.patient')}
          </h2>
          <PatientIdentity person={p.patient} />
        </section>

        <section className="mt-4 rounded-xl bg-slate-50 p-4 print:bg-white">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-ink-600">
            {t('orders.print.medicine')}
          </h2>
          <p className="text-xl font-bold text-ink-900">{medicine}</p>
          <p className="mt-1 text-ink-900">
            {t('orders.prescriptions.line', {
              dose: p.dose,
              route: t(`orders.route.${asRoute(p.route)}`),
              frequency: p.frequency,
              days: p.duration_days,
            })}
          </p>
          <p className="text-ink-900">
            {t('orders.prescriptions.quantity', { quantity: p.quantity, unit: p.quantity_unit })}
          </p>
          {p.instructions ? <p className="mt-2 text-ink-900">{p.instructions}</p> : null}
        </section>

        <footer className="mt-6 border-t border-slate-200 pt-4 text-sm text-ink-700">
          <p>
            {t('orders.print.forPharmacist', { url: `${verifyUrl.split('/verify/')[0]}/verify` })}
          </p>
          <p className="mt-1 font-semibold text-ink-900">
            {valid
              ? t('orders.print.validUntil', {
                  when: format.dateTime(new Date(`${p.valid_until}T12:00:00Z`), {
                    dateStyle: 'long',
                  }),
                })
              : t('orders.print.notValidFooter')}
          </p>
          <p className="mt-1">{t('orders.print.validity')}</p>
        </footer>
      </article>
    </div>
  );
}
