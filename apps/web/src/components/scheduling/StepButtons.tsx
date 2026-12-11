'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { appointmentStep } from '@/lib/scheduling/actions';

import { SchedForm } from './SchedForm';

type Step = 'confirm' | 'decline' | 'checkIn' | 'start' | 'complete' | 'noShow' | 'cancel';

/** The clinician's next steps for one appointment. Declining or cancelling asks for a short note first. */
export function StepButtons({ appointmentId, steps }: { appointmentId: string; steps: Step[] }) {
  const t = useTranslations('scheduling.steps');
  const [withNote, setWithNote] = useState<Step | null>(null);
  if (withNote) {
    return (
      <SchedForm
        action={appointmentStep}
        submitLabel={t(withNote)}
        tone="danger"
        hidden={{ appointmentId, step: withNote }}
        className="w-full space-y-3"
      >
        <label className="block">
          <span className="text-sm font-medium">{t('note')}</span>
          <textarea
            name="note"
            maxLength={500}
            rows={2}
            className="mt-1 block w-full rounded-lg border border-slate-300 bg-white px-3 py-2"
          />
        </label>
        <button
          type="button"
          onClick={() => setWithNote(null)}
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
        step === 'decline' || step === 'cancel' ? (
          <button
            key={step}
            type="button"
            onClick={() => setWithNote(step)}
            className="inline-flex min-h-12 items-center rounded-xl border border-red-300 bg-white px-4 font-semibold text-red-800 hover:bg-red-50"
          >
            {t(step)}
          </button>
        ) : (
          <SchedForm
            key={step}
            action={appointmentStep}
            submitLabel={t(step)}
            tone={step === 'noShow' ? 'secondary' : 'primary'}
            hidden={{ appointmentId, step }}
            className="contents"
          />
        ),
      )}
    </>
  );
}
