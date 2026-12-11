'use client';

import { useTranslations } from 'next-intl';

import { decideAvailability } from '@/lib/scheduling/actions';

import { SchedForm } from './SchedForm';

/** Approve, or refuse with a reason the clinician will read. */
export function DecisionForm({ ruleId }: { ruleId: string }) {
  const t = useTranslations('scheduling.approvals');
  return (
    <div className="mt-4 grid gap-3 sm:grid-cols-2">
      <SchedForm
        action={decideAvailability}
        submitLabel={t('approve')}
        hidden={{ ruleId, decision: 'approve' }}
        className="space-y-2"
      />
      <SchedForm
        action={decideAvailability}
        submitLabel={t('reject')}
        tone="danger"
        hidden={{ ruleId, decision: 'reject' }}
        className="space-y-2"
      >
        <label className="block">
          <span className="text-sm font-medium">{t('reason')}</span>
          <textarea
            name="note"
            required
            minLength={5}
            maxLength={500}
            rows={2}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
          />
        </label>
      </SchedForm>
    </div>
  );
}
