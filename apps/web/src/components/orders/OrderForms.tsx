'use client';

import { useLocale, useTranslations } from 'next-intl';

import { ClinForm, SelectField, TextArea, TextField } from '@/components/clinical/ClinForm';
import type { CodeOption } from '@/lib/clinical/load';
import { cancelPrescription, createReferral, prescribe, referralStep } from '@/lib/orders/actions';
import { NOTE_REQUIRED, ROUTES, type ReferralStep, URGENCIES } from '@/lib/orders/rules';

/**
 * Prescribing from the essential-medicines list. The database checks the patient's recorded allergies: a match stops
 * the prescription and lists the allergies; the clinician either chooses another medicine or gives a reason.
 */
export function PrescribeForm({
  encounterId,
  medicines,
}: {
  encounterId: string;
  medicines: readonly CodeOption[];
}) {
  const t = useTranslations('clinical');
  const locale = useLocale();
  return (
    <ClinForm
      action={prescribe}
      ids={['prescriptionId']}
      hidden={{ encounterId }}
      submitLabel={t('orders.prescribe.submit')}
      doneMessage={t('orders.prescribe.done')}
      renderState={(state) =>
        state.conflicts?.length ? (
          <div className="rounded-lg border-2 border-red-600 bg-red-50/60 p-3">
            <p className="font-semibold text-red-900">{t('orders.prescribe.overrideTitle')}</p>
            <p className="mt-1 text-sm text-ink-800">{t('orders.prescribe.overrideText')}</p>
            <input
              type="hidden"
              name="acknowledged"
              value={state.conflicts.map((c) => c.code).join(',')}
            />
            <TextArea
              label={t('orders.prescribe.overrideReason')}
              name="override"
              rows={2}
              maxLength={500}
            />
          </div>
        ) : null
      }
    >
      <SelectField
        label={t('orders.prescribe.medicine')}
        name="code"
        required
        placeholder={t('common.choose')}
        options={medicines.map((m) => ({
          value: m.code,
          label: locale === 'fr' ? m.display_fr : m.display_en,
        }))}
      />
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label={t('orders.prescribe.dose')} name="dose" required maxLength={100} />
        <SelectField
          label={t('orders.prescribe.route')}
          name="route"
          required
          placeholder={t('common.choose')}
          options={ROUTES.map((r) => ({ value: r, label: t(`orders.route.${r}`) }))}
        />
      </div>
      <TextField
        label={t('orders.prescribe.frequency')}
        name="frequency"
        required
        maxLength={100}
        hint={t('orders.prescribe.frequencyHint')}
      />
      <div className="grid gap-3 sm:grid-cols-3">
        <TextField
          label={t('orders.prescribe.days')}
          name="duration_days"
          type="number"
          min={1}
          max={365}
          required
        />
        <TextField
          label={t('orders.prescribe.quantity')}
          name="quantity"
          type="number"
          min={0.01}
          max={10000}
          step="any"
          required
        />
        <TextField
          label={t('orders.prescribe.unit')}
          name="quantity_unit"
          required
          maxLength={30}
        />
      </div>
      <TextArea
        label={t('orders.prescribe.instructions')}
        name="instructions"
        rows={2}
        maxLength={500}
      />
    </ClinForm>
  );
}

export function CancelPrescriptionForm({
  prescriptionId,
  encounterId,
}: {
  prescriptionId: string;
  encounterId?: string | undefined;
}) {
  const t = useTranslations('clinical');
  return (
    <ClinForm
      action={cancelPrescription}
      hidden={{ prescriptionId, ...(encounterId ? { encounterId } : {}) }}
      submitLabel={t('orders.prescriptions.cancel')}
      tone="danger"
      doneMessage={t('orders.prescriptions.cancelled')}
    >
      <TextArea
        label={t('orders.prescriptions.cancelReason')}
        name="reason"
        required
        rows={2}
        minLength={5}
        maxLength={500}
      />
    </ClinForm>
  );
}

/** A referral from the consultation: sent at once, or kept as a draft to finish later. */
export function ReferralForm({
  encounterId,
  destinations,
}: {
  encounterId: string;
  destinations: readonly { organization_id: string; name: string }[];
}) {
  const t = useTranslations('clinical');
  return (
    <ClinForm
      action={createReferral}
      ids={['referralId']}
      hidden={{ encounterId }}
      submitLabel={t('orders.refer.send')}
      extraSubmit={{ label: t('orders.refer.saveDraft'), name: 'draft', value: 'yes' }}
      doneMessage={t('orders.refer.done')}
    >
      <SelectField
        label={t('orders.refer.to')}
        name="to"
        required
        placeholder={t('common.choose')}
        options={destinations.map((d) => ({ value: d.organization_id, label: d.name }))}
      />
      <SelectField
        label={t('orders.refer.urgency')}
        name="urgency"
        required
        placeholder={t('common.choose')}
        options={URGENCIES.map((u) => ({ value: u, label: t(`orders.urgency.${u}`) }))}
      />
      <TextArea
        label={t('orders.refer.reason')}
        name="reason"
        required
        rows={2}
        minLength={5}
        maxLength={500}
      />
      <TextArea
        label={t('orders.refer.summary')}
        name="summary"
        required
        rows={4}
        minLength={5}
        maxLength={2000}
      />
      <p className="text-sm text-ink-600">{t('orders.refer.summaryHint')}</p>
      <TextArea
        label={t('orders.refer.instructions')}
        name="instructions"
        rows={2}
        maxLength={500}
      />
      <p className="text-sm text-ink-600">{t('orders.refer.consentNote')}</p>
      <p className="rounded-lg border border-red-300 bg-red-50 px-3 py-2 text-sm font-semibold text-red-900">
        {t('orders.refer.emergencyNotice')}
      </p>
    </ClinForm>
  );
}

const STEP_TONE: Partial<Record<ReferralStep, 'danger' | 'secondary'>> = {
  cancel: 'danger',
  decline: 'danger',
  close: 'secondary',
};

/** One button per allowed step; steps that need a note open a small form first. */
export function ReferralStepForm({
  referralId,
  step,
  encounterId,
}: {
  referralId: string;
  step: ReferralStep;
  encounterId?: string | undefined;
}) {
  const t = useTranslations('clinical');
  const hidden = { referralId, step, ...(encounterId ? { encounterId } : {}) };
  if (!NOTE_REQUIRED.has(step)) {
    return (
      <ClinForm
        action={referralStep}
        hidden={hidden}
        submitLabel={t(`orders.step.${step}`)}
        tone={STEP_TONE[step] ?? 'primary'}
        className="inline-block"
      />
    );
  }
  return (
    <details className="w-full rounded-lg border border-slate-200 p-3">
      <summary className="flex min-h-12 cursor-pointer items-center font-semibold text-brand-700">
        {t(`orders.step.${step}`)}
      </summary>
      <div className="mt-2">
        <ClinForm
          action={referralStep}
          hidden={hidden}
          submitLabel={t(`orders.step.${step}`)}
          tone={STEP_TONE[step] ?? 'primary'}
        >
          <TextArea
            label={t(`orders.stepNote.${step as 'cancel' | 'decline' | 'outcome'}`)}
            name="note"
            required
            rows={step === 'outcome' ? 4 : 2}
            minLength={5}
            maxLength={step === 'outcome' ? 2000 : 500}
          />
        </ClinForm>
      </div>
    </details>
  );
}
