import { getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { AllergyPanel, ChartView } from '@/components/clinical/ChartView';
import { PatientBanner } from '@/components/clinical/PatientBanner';
import { PatientLabResults } from '@/components/lab/PatientLabResults';
import { PatientPharmacy } from '@/components/pharmacy/PatientPharmacy';
import { PatientReferralList, PrescriptionList } from '@/components/orders/OrderLists';
import { Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';
import { loadChart } from '@/lib/clinical/load';
import { loadPatientPrescriptions, loadPatientReferrals } from '@/lib/orders/load';
import { myPatientChoices } from '@/lib/scheduling/load';

/**
 * My health record in plain words: allergies, health problems, medicines, measurements, vaccinations, documents and
 * consultation notes (signed ones only). A caregiver with "view record" sees a dependant's record with ?for=<id>.
 * Each opening is one audited read (api.patient_chart).
 */
export default async function MyHealthPage({
  params,
  searchParams,
}: {
  params: Promise<{ locale: string }>;
  searchParams: Promise<{ for?: string | string[] }>;
}) {
  await resolveLocaleParam(params);
  const t = await getTranslations('clinical');
  const { userId } = await getAuthState();
  const choices = await myPatientChoices(userId ?? '');
  const wanted = z.guid().safeParse((await searchParams).for);
  const current =
    (wanted.success ? choices.find((c) => c.patientId === wanted.data) : undefined) ??
    choices.find((c) => c.isSelf) ??
    choices[0];

  if (!current) {
    return (
      <>
        <PageHeader title={t('health.title')} intro={t('health.intro')} icon="heart" />
        <div className="mx-auto max-w-3xl px-4 py-10">
          <EmptyState icon="user" title={t('health.noRecord')} text={t('health.noRecordText')} />
        </div>
      </>
    );
  }

  const [chart, prescriptions, referrals] = await Promise.all([
    loadChart(current.patientId, current.isSelf ? 'own_record' : 'caregiver'),
    loadPatientPrescriptions(current.patientId),
    loadPatientReferrals(current.patientId),
  ]);
  return (
    <>
      <PageHeader title={t('health.title')} intro={t('health.intro')} icon="heart" />
      {choices.length > 1 ? (
        <nav aria-label={t('health.whose')} className="mx-auto max-w-6xl px-4 pt-4">
          <ul className="no-scrollbar -mx-4 flex gap-2 overflow-x-auto px-4 py-1">
            {choices.map((c) => (
              <li key={c.patientId}>
                <Link
                  href={`/patient/health?for=${c.patientId}`}
                  aria-current={c.patientId === current.patientId ? 'page' : undefined}
                  className={`inline-flex min-h-12 items-center rounded-full whitespace-nowrap px-4 text-sm font-semibold ring-1 ${
                    c.patientId === current.patientId
                      ? 'bg-brand-700 text-white ring-brand-700'
                      : 'bg-white text-ink-800 ring-slate-300'
                  }`}
                >
                  {c.isSelf ? t('health.myself') : (c.name ?? t('health.someone'))}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      ) : null}
      {chart.ok ? (
        <>
          <div className="mt-4">
            <PatientBanner patient={chart.value.patient} />
          </div>
          <div className="mx-auto max-w-6xl space-y-6 px-4 py-6">
            <p className="rounded-xl bg-brand-50 px-4 py-3 text-ink-800">{t('health.explain')}</p>
            <AllergyPanel allergies={chart.value.allergies} />
            <ChartView chart={chart.value} mode="patient" />
            <div id="results" className="scroll-mt-20">
              <PatientLabResults patientId={current.patientId} />
            </div>
            <div id="medicines" className="scroll-mt-20" />
            <Card>
              <h2 className="text-lg font-bold text-ink-900">
                {t('orders.patientPrescriptions.title')}
              </h2>
              <p className="mt-1 text-sm text-ink-600">{t('orders.patientPrescriptions.intro')}</p>
              <div className="mt-3">
                {prescriptions.ok ? (
                  <PrescriptionList prescriptions={prescriptions.value} mode="patient" />
                ) : (
                  <p role="alert" className="text-ink-700">
                    {t('orders.loadFailed')}
                  </p>
                )}
              </div>
            </Card>
            {prescriptions.ok ? (
              <PatientPharmacy patientId={current.patientId} prescriptions={prescriptions.value} />
            ) : null}
            <Card>
              <h2 className="text-lg font-bold text-ink-900">
                {t('orders.patientReferrals.title')}
              </h2>
              <div className="mt-3">
                {referrals.ok ? (
                  <PatientReferralList referrals={referrals.value} />
                ) : (
                  <p role="alert" className="text-ink-700">
                    {t('orders.loadFailed')}
                  </p>
                )}
              </div>
            </Card>
          </div>
        </>
      ) : (
        <div className="mx-auto max-w-3xl px-4 py-10">
          <EmptyState
            icon="lock"
            title={t('health.notAllowed')}
            text={t('health.notAllowedText')}
          />
        </div>
      )}
    </>
  );
}
