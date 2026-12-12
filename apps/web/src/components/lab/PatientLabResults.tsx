import { getTranslations } from 'next-intl/server';

import { Card } from '@/components/ui/Card';
import { loadMyResults } from '@/lib/lab/load';

import { LabRequestCard } from './LabRequestCard';

/** The patient's (or a dependant's) lab results: released ones, and sensitive ones once the clinician reviewed them. */
export async function PatientLabResults({ patientId }: { patientId: string }) {
  const t = await getTranslations('lab');
  const results = await loadMyResults(patientId);
  return (
    <Card>
      <h2 className="text-lg font-bold text-ink-900">{t('patient.title')}</h2>
      <p className="mt-1 text-sm text-ink-600">{t('patient.intro')}</p>
      <div className="mt-3 space-y-3">
        {results.ok ? (
          results.value.length ? (
            results.value.map((r) => <LabRequestCard key={r.id} request={r} view="patient" />)
          ) : (
            <p className="text-ink-600">{t('patient.none')}</p>
          )
        ) : (
          <p role="alert" className="text-ink-700">
            {t(`load.${results.reason}`)}
          </p>
        )}
      </div>
    </Card>
  );
}
