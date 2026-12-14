import { getMessages, getTranslations } from 'next-intl/server';

import { ActionForm } from '@/components/ui/ActionForm';
import { Card } from '@/components/ui/Card';
import { planFollowUp } from '@/lib/follow-up/actions';
import { loadPatientFollowUps } from '@/lib/follow-up/load';
import { dayDate, PROGRAMMES } from '@/lib/follow-up/rules';
import { doualaDay, doualaToday } from '@/lib/scheduling/rules';

import { CloseFollowUp } from './CloseFollowUp';
import { FollowUpItem } from './FollowUpItem';

const input =
  'mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 focus-visible:ring-2 focus-visible:ring-brand-700';

/**
 * Follow-up visits in the consultation. The clinician types every date: the platform holds no visit schedule and
 * suggests none (approved protocols belong to clinical governance).
 */
export async function ConsultationFollowUp({
  encounterId,
  patientId,
  patientName,
  canPlan,
}: {
  encounterId: string;
  patientId: string;
  patientName: string;
  canPlan: boolean;
}) {
  const t = await getTranslations('followUp');
  const errors = (await getMessages()).followUp.errors;
  const plan = await loadPatientFollowUps(patientId);
  const items = plan?.follow_ups ?? null;
  const today = dayDate(doualaToday()).getTime();
  const after = (days: number) => doualaDay(new Date(today + days * 86_400_000).toISOString());
  return (
    <Card>
      <h2 className="text-lg font-bold text-ink-900">{t('consult.title')}</h2>
      {items === null ? (
        <p role="alert" className="mt-3 text-ink-700">
          {t('loadFailed')}
        </p>
      ) : items.length === 0 ? (
        <p className="mt-3 text-ink-600">{t('consult.none')}</p>
      ) : (
        <ul className="mt-3 space-y-3">
          {items.map((f) => (
            <FollowUpItem key={f.id} item={f}>
              <CloseFollowUp item={f} who={patientName} />
            </FollowUpItem>
          ))}
        </ul>
      )}
      {canPlan ? (
        <details className="mt-4">
          <summary className="inline-flex min-h-12 cursor-pointer items-center font-semibold text-brand-700">
            {t('consult.add')}
          </summary>
          <ActionForm
            action={planFollowUp}
            errors={errors}
            idField="followUpId"
            hidden={{ encounterId }}
            submitLabel={t('consult.submit')}
            doneMessage={t('consult.saved')}
            className="mt-2 grid gap-4 sm:grid-cols-2"
          >
            <label className="block text-sm font-semibold text-ink-900">
              {t('consult.programme')}
              <select name="programme" required defaultValue="" className={input}>
                <option value="" disabled>
                  {t('consult.choose')}
                </option>
                {PROGRAMMES.map((p) => (
                  <option key={p} value={p}>
                    {t(`programme.${p}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-semibold text-ink-900">
              {t('consult.dueOn')}
              <input
                type="date"
                name="dueOn"
                required
                min={after(1)}
                max={after(730)}
                className={input}
              />
            </label>
            <label className="block text-sm font-semibold text-ink-900 sm:col-span-2">
              {t('consult.what')}
              <input name="title" required minLength={3} maxLength={120} className={input} />
            </label>
            <label className="block text-sm font-semibold text-ink-900 sm:col-span-2">
              {t('consult.instructions')}
              <textarea
                name="instructions"
                maxLength={500}
                rows={3}
                className={`${input} py-2 font-normal`}
              />
            </label>
            <p className="text-sm text-ink-600 sm:col-span-2">{t('consult.hint')}</p>
            {plan && !plan.reminders ? (
              <p className="rounded-xl bg-amber-50 px-3 py-2 text-sm text-amber-900 sm:col-span-2">
                {t('consult.nobody')}
              </p>
            ) : null}
          </ActionForm>
        </details>
      ) : null}
    </Card>
  );
}
