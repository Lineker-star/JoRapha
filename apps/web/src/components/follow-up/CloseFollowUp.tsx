import { getMessages, getTranslations } from 'next-intl/server';

import { ActionForm } from '@/components/ui/ActionForm';
import { cancelFollowUp, correctFollowUp, finishFollowUp } from '@/lib/follow-up/actions';
import type { FollowUp } from '@/lib/follow-up/rules';
import { doualaDay, doualaToday } from '@/lib/scheduling/rules';

const input =
  'mt-1 min-h-12 w-full rounded-xl border border-slate-300 bg-white px-3 focus-visible:ring-2 focus-visible:ring-brand-700';

/**
 * The visit took place, or is no longer needed, after a tick that repeats the patient and the visit. Both are final:
 * a closed entry offers a correction instead, which is a new entry linked to it (RULE-04).
 */
export async function CloseFollowUp({ item, who }: { item: FollowUp; who: string }) {
  const t = await getTranslations('followUp');
  const errors = (await getMessages()).followUp.errors;
  if (item.corrected) return null;
  const check = (
    <label className="flex min-h-12 items-center gap-3 text-sm text-ink-900">
      <input type="checkbox" required className="h-5 w-5 shrink-0" />
      <span>{t('close.check', { who, title: item.title })}</span>
    </label>
  );
  if (item.status !== 'planned')
    return (
      <details className="mt-3">
        <summary className="inline-flex min-h-12 cursor-pointer items-center text-sm font-semibold text-brand-700">
          {t('correct.open')}
        </summary>
        <ActionForm
          action={correctFollowUp}
          errors={errors}
          idField="correctionId"
          hidden={{ followUpId: item.id }}
          submitLabel={t('correct.submit')}
          className="mt-2 space-y-3 rounded-xl bg-surface-muted p-4"
        >
          <p className="text-sm text-ink-700">{t('correct.text')}</p>
          <label className="block text-sm font-semibold text-ink-900">
            {t('consult.dueOn')}
            <input type="date" name="dueOn" required defaultValue={item.due_on} className={input} />
          </label>
          <label className="block text-sm font-semibold text-ink-900">
            {t('correct.reason')}
            <input name="reason" required minLength={5} maxLength={500} className={input} />
          </label>
        </ActionForm>
      </details>
    );
  return (
    <details className="mt-3">
      <summary className="inline-flex min-h-12 cursor-pointer items-center text-sm font-semibold text-brand-700">
        {t('close.open')}
      </summary>
      <p className="mt-1 text-sm text-ink-600">{t('close.patientSees')}</p>
      <div className="mt-3 grid gap-5 rounded-xl bg-surface-muted p-4 sm:grid-cols-2">
        <ActionForm
          action={finishFollowUp}
          errors={errors}
          hidden={{ followUpId: item.id }}
          submitLabel={t('close.done')}
        >
          <label className="block text-sm font-semibold text-ink-900">
            {t('close.doneOn')}
            <input
              type="date"
              name="doneOn"
              required
              min={doualaDay(item.created_at)}
              max={doualaToday()}
              className={input}
            />
          </label>
          <label className="block text-sm font-semibold text-ink-900">
            {t('close.note')}
            <input name="note" maxLength={500} className={input} />
          </label>
          {check}
        </ActionForm>
        <ActionForm
          action={cancelFollowUp}
          errors={errors}
          hidden={{ followUpId: item.id }}
          submitLabel={t('close.cancel')}
          tone="secondary"
        >
          <label className="block text-sm font-semibold text-ink-900">
            {t('close.reason')}
            <input name="note" required minLength={5} maxLength={500} className={input} />
          </label>
          {check}
        </ActionForm>
      </div>
    </details>
  );
}
