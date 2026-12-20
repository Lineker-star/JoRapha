import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { Card } from '@/components/ui/Card';
import { buttonClass } from '@/components/ui/Button';
import { Link } from '@/i18n/navigation';
import { labStep, orderTest, reviewResult } from '@/lib/lab/actions';
import { loadClinicianResults, loadTestOptions } from '@/lib/lab/load';
import { TIME_ZONE } from '@/lib/scheduling/rules';

import { LabForm } from './LabForm';
import { LabRequestCard } from './LabRequestCard';

/**
 * Lab tests in the consultation (Step 5.1): order a test (price with its source date, RULE-08), mark the specimen
 * collected, print its label, and review released results. Results appear only once the laboratory released them.
 */
export async function ConsultationLab({
  encounterId,
  patientId,
  canOrder,
}: {
  encounterId: string;
  patientId: string;
  canOrder: boolean;
}) {
  const t = await getTranslations('lab');
  const locale = (await getLocale()) === 'en' ? 'en' : 'fr';
  const format = await getFormatter();
  const [options, results] = await Promise.all([
    canOrder ? loadTestOptions() : Promise.resolve(null),
    loadClinicianResults(patientId),
  ]);
  const input =
    'min-h-12 w-full rounded-xl border border-slate-300 px-3 focus-visible:ring-2 focus-visible:ring-brand-700';
  return (
    <Card>
      <h2 className="text-lg font-bold text-ink-900">{t('consult.title')}</h2>
      {canOrder ? (
        options && options.ok && options.value.length ? (
          <LabForm
            action={orderTest}
            idField="requestId"
            hidden={{ encounterId }}
            submitLabel={t('consult.order')}
            doneMessage={t('consult.ordered')}
            className="mt-3 space-y-3"
          >
            <label className="block text-sm font-semibold text-ink-900" htmlFor="lab-test">
              {t('consult.test')}
            </label>
            <select id="lab-test" name="catalogueId" required className={input} defaultValue="">
              <option value="" disabled>
                {t('consult.choose')}
              </option>
              {options.value.map((o) => (
                <option key={o.id} value={o.id}>
                  {`${locale === 'fr' ? o.name_fr : o.name_en} — ${o.lab} — ${
                    o.price_xaf !== null && o.price_updated_at
                      ? t('consult.price', {
                          amount: format.number(o.price_xaf),
                          date: format.dateTime(new Date(o.price_updated_at), {
                            dateStyle: 'medium',
                            timeZone: TIME_ZONE,
                          }),
                        })
                      : t('consult.noPrice')
                  }`}
                </option>
              ))}
            </select>
            <fieldset className="flex flex-wrap gap-4">
              <legend className="text-sm font-semibold text-ink-900">
                {t('consult.priority')}
              </legend>
              {(['routine', 'urgent'] as const).map((p) => (
                <label key={p} className="flex min-h-12 items-center gap-2">
                  <input
                    type="radio"
                    name="priority"
                    value={p}
                    defaultChecked={p === 'routine'}
                    className="h-5 w-5"
                  />
                  {t(`consult.${p}`)}
                </label>
              ))}
            </fieldset>
            <label className="block text-sm font-semibold text-ink-900" htmlFor="lab-note">
              {t('consult.note')}
            </label>
            <textarea
              id="lab-note"
              name="note"
              maxLength={500}
              rows={2}
              className="w-full rounded-xl border border-slate-300 p-2"
            />
          </LabForm>
        ) : (
          <p className="mt-2 text-ink-600">
            {options && !options.ok ? t(`load.${options.reason}`) : t('consult.noTests')}
          </p>
        )
      ) : null}
      <div className="mt-4 space-y-3">
        {results.ok ? (
          results.value.length ? (
            results.value.map((r) => (
              <LabRequestCard key={r.id} request={r} view="clinician">
                <Link href={`/lab-label/${r.id}`} className={buttonClass('secondary')}>
                  {t('worklist.printLabel')}
                </Link>
                {r.status === 'requested' ? (
                  <LabForm
                    action={labStep}
                    tone="secondary"
                    hidden={{ requestId: r.id, step: 'collected' }}
                    submitLabel={t('step.collected')}
                  />
                ) : null}
                {r.status === 'released' ? (
                  <LabForm
                    action={reviewResult}
                    hidden={{ requestId: r.id }}
                    submitLabel={t('consult.review')}
                    doneMessage={t('consult.reviewed')}
                  >
                    <label
                      className="block text-sm font-semibold text-ink-900"
                      htmlFor={`review-${r.id}`}
                    >
                      {t('consult.reviewNote')}
                    </label>
                    <textarea
                      id={`review-${r.id}`}
                      name="note"
                      maxLength={1000}
                      rows={2}
                      className="w-full rounded-xl border border-slate-300 p-2"
                    />
                  </LabForm>
                ) : null}
              </LabRequestCard>
            ))
          ) : (
            <p className="text-ink-600">{t('consult.none')}</p>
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
