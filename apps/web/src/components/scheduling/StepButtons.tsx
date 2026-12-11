'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { appointmentStep } from '@/lib/scheduling/actions';
import type { ClinicianStep } from '@/lib/scheduling/rules';

import { SchedForm } from './SchedForm';

/** Steps that change the visit for the patient: asked a second time before they are sent. */
const ASK_FIRST = new Set<ClinicianStep>(['decline', 'cancel', 'noShow', 'patientLeft']);

/**
 * The clinician's next steps for one appointment. Declining, cancelling and "did not come" ask for confirmation;
 * "patient left" needs a short reason, which is kept with the appointment (0028). No other note is stored, so none
 * is asked for.
 */
export function StepButtons({
  appointmentId,
  steps,
}: {
  appointmentId: string;
  steps: ClinicianStep[];
}) {
  const t = useTranslations('scheduling.steps');
  const [asking, setAsking] = useState<ClinicianStep | null>(null);

  if (asking) {
    return (
      <SchedForm
        action={appointmentStep}
        submitLabel={t(asking)}
        tone="danger"
        hidden={{ appointmentId, step: asking }}
        className="w-full space-y-3"
      >
        <p className="text-sm font-medium text-ink-700">{t(`ask.${asking}` as 'ask.cancel')}</p>
        {asking === 'patientLeft' ? (
          <label className="block">
            <span className="text-sm font-medium">{t('leftReason')}</span>
            <textarea
              name="note"
              required
              minLength={5}
              maxLength={500}
              rows={2}
              className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
            />
          </label>
        ) : null}
        <button
          type="button"
          onClick={() => setAsking(null)}
          className="text-sm font-medium text-ink-600 hover:underline"
        >
          {t('back')}
        </button>
      </SchedForm>
    );
  }
  return (
    <>
      {steps.map((step) =>
        ASK_FIRST.has(step) ? (
          <button
            key={step}
            type="button"
            onClick={() => setAsking(step)}
            className={
              step === 'noShow'
                ? 'inline-flex min-h-12 items-center rounded-xl border border-slate-300 bg-white px-4 font-semibold text-ink-900 hover:bg-surface-muted'
                : 'inline-flex min-h-12 items-center rounded-xl border border-red-300 bg-white px-4 font-semibold text-red-800 hover:bg-red-50'
            }
          >
            {t(step)}
          </button>
        ) : (
          <SchedForm
            key={step}
            action={appointmentStep}
            submitLabel={t(step)}
            hidden={{ appointmentId, step }}
            className="contents"
          />
        ),
      )}
    </>
  );
}
