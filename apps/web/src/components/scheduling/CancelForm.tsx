'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { appointmentStep } from '@/lib/scheduling/actions';

import { SchedForm } from './SchedForm';

/** Patient side: cancel a request or a confirmed visit before it starts, after a second tap. */
export function CancelForm({ appointmentId }: { appointmentId: string }) {
  const t = useTranslations('scheduling.appointments');
  const [asking, setAsking] = useState(false);
  if (!asking) {
    return (
      <button
        type="button"
        onClick={() => setAsking(true)}
        className="inline-flex min-h-12 items-center rounded-xl border border-red-300 bg-white px-4 font-semibold text-red-800 hover:bg-red-50"
      >
        {t('cancel')}
      </button>
    );
  }
  return (
    <SchedForm
      action={appointmentStep}
      submitLabel={t('cancelConfirm')}
      tone="danger"
      hidden={{ appointmentId, step: 'cancel' }}
      className="flex flex-wrap items-center gap-3"
    >
      <span className="text-sm text-ink-700">{t('cancelQuestion')}</span>
    </SchedForm>
  );
}
