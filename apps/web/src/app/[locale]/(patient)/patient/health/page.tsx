import { getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { AllergyPanel, ChartView } from '@/components/clinical/ChartView';
import { PatientBanner } from '@/components/clinical/PatientBanner';
import { PatientLabResults } from '@/components/lab/PatientLabResults';
import { PatientPharmacy } from '@/components/pharmacy/PatientPharmacy';
import { PatientReferralList, PrescriptionList } from '@/components/orders/OrderLists';
import { Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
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
  const tf = await getTranslations('followUp');
  const { userId } = await getAuthState();
  const choices = await myPatientChoices(userId ?? '');
  const wanted = z.guid().safeParse((await searchParams).for);
  // With several people, never guess: a notice does not say whose record it is about.
  const current = wanted.success
    ? choices.find((c) => c.patientId === wanted.data)
    : choices.length === 1
      ? choices[0]
      : undefined;

  if (!current && choices.length > 0) {
    return (
      <>
        <PageHeader
          image="/images/photos/records.webp"
          title={t('health.title')}
          intro={t('health.whose')}
          icon="heart"
        />
        <ul className="mx-auto max-w-3xl space-y-3 px-4 py-5">
          {choices.map((c) => (
            <li key={c.patientId}>
              <Link
                href={`/patient/health?for=${c.patientId}`}
                prefetch={false}
                className="flex min-h-16 items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 text-lg font-semibold shadow-card active:scale-[0.99]"
              >
                <Icon name="user" className="h-6 w-6 shrink-0 text-brand-700" />
                <span className="min-w-0 flex-1">
                  {c.isSelf ? t('health.myself') : (c.name ?? t('health.someone'))}
                </span>
                <Icon name="chevronRight" className="h-5 w-5 shrink-0 text-ink-400" />
              </Link>
            </li>
          ))}
        </ul>
      </>
    );
  }
  if (!current) {
    return (
      <>
        <PageHeader
          image="/images/photos/records.webp"
          title={t('health.title')}
          intro={t('health.intro')}
          icon="heart"
        />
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
      <PageHeader
        image="/images/photos/records.webp"
        title={t('health.title')}
        intro={t('health.intro')}
        icon="heart"
      />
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
                      ? 'bg-brand-400 text-brand-950 ring-brand-400'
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
            <Link
              href="/patient/follow-ups"
              className="flex min-h-16 items-center gap-3 rounded-2xl border border-slate-200/80 bg-white p-4 font-semibold shadow-card active:scale-[0.99]"
            >
              <Icon name="clipboard" className="h-6 w-6 shrink-0 text-brand-700" />
              <span className="min-w-0 flex-1">{tf('mine.title')}</span>
              <Icon name="chevronRight" className="h-5 w-5 shrink-0 text-ink-400" />
            </Link>
            <ChartView chart={chart.value} mode="patient" />
            <div id="results" className="scroll-mt-56">
              <PatientLabResults patientId={current.patientId} />
            </div>
            <div id="medicines" className="scroll-mt-56" />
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
