'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Field, FormMessage } from '@/components/auth/FormParts';
import {
  respondToInfoRequest,
  submitApplication,
  submitRenewal,
} from '@/lib/credentialing/actions';
import { MAX_QUALIFICATIONS, SPECIALTIES } from '@/lib/credentialing/rules';

import { buttonClass } from './buttonClass';
import { ActionForm, DocumentField, SelectField, TextAreaField } from './parts';

const STEPS = ['identity', 'registration', 'qualifications', 'practice'] as const;

/**
 * Four-step application. Every step stays mounted (hidden when inactive), so nothing typed or uploaded is lost;
 * each step is checked before the next one opens, and it all goes in one submission.
 */
export function ApplicationWizard({
  facilities,
}: {
  facilities: readonly { id: string; name: string }[];
}) {
  const t = useTranslations('credentialing');
  const [step, setStep] = useState(0);
  const [qualifications, setQualifications] = useState(1);
  const [busy, setBusy] = useState<ReadonlySet<string>>(new Set());
  const [missingDocument, setMissingDocument] = useState(false);
  const last = step === STEPS.length - 1;

  const track = (name: string) => (uploading: boolean) => {
    setMissingDocument(false);
    setBusy((current) => {
      const next = new Set(current);
      if (uploading) next.add(name);
      else next.delete(name);
      return next;
    });
  };

  function goNext(form: HTMLFormElement | null) {
    const fieldset = form?.querySelector(`[data-step="${step}"]`);
    if (!fieldset) return;
    const inputs = fieldset.querySelectorAll<HTMLInputElement>('input, select');
    for (const input of inputs) if (!input.reportValidity()) return;
    // A chosen file is not enough: Storage must have confirmed it.
    const paths = fieldset.querySelectorAll<HTMLInputElement>('input[name$=".evidencePath"]');
    if ([...paths].some((input) => !input.value)) {
      setMissingDocument(true);
      return;
    }
    setMissingDocument(false);
    setStep(step + 1);
  }

  const stepProps = (index: number) => ({
    'data-step': index,
    hidden: step !== index,
    className: 'space-y-4',
  });

  return (
    <ActionForm
      action={submitApplication}
      submitLabel={t('wizard.submit')}
      hideSubmit={!last}
      disabled={busy.size > 0}
    >
      <p className="text-sm text-ink-600" aria-live="polite">
        {t('wizard.progress', { step: step + 1, total: STEPS.length })}
      </p>

      <fieldset {...stepProps(0)}>
        <legend className="text-lg font-semibold">{t('wizard.steps.identity')}</legend>
        <p className="text-ink-600">{t('wizard.identityHint')}</p>
        <Field label={t('fields.familyName')} name="familyName" maxLength={100} required />
        <Field label={t('fields.givenNames')} name="givenNames" maxLength={150} required />
        <Field
          label={t('fields.displayName')}
          hint={t('fields.displayNameHint')}
          name="displayName"
          minLength={2}
          maxLength={200}
          required
        />
        <Field label={t('fields.phone')} name="phone" type="tel" autoComplete="tel-national" />
      </fieldset>

      <fieldset {...stepProps(1)}>
        <legend className="text-lg font-semibold">{t('wizard.steps.registration')}</legend>
        <Field
          label={t('fields.council')}
          name="registration.issuer"
          minLength={2}
          maxLength={200}
          required
        />
        <Field
          label={t('fields.registrationNumber')}
          name="registration.number"
          maxLength={100}
          required
        />
        <Field label={t('fields.issuedOn')} name="registration.issuedOn" type="date" />
        <Field label={t('fields.expiresOn')} name="registration.expiresOn" type="date" />
        <DocumentField
          name="registration"
          label={t('fields.registrationDocument')}
          onBusyChange={track('registration')}
        />
      </fieldset>

      <fieldset {...stepProps(2)}>
        <legend className="text-lg font-semibold">{t('wizard.steps.qualifications')}</legend>
        {Array.from({ length: qualifications }, (_, i) => (
          <div
            key={i}
            className="space-y-4 rounded-xl border border-slate-200/80 bg-white p-4 shadow-card"
          >
            <p className="font-medium">{t('wizard.qualification', { number: i + 1 })}</p>
            <Field
              label={t('fields.institution')}
              name={`qualification${i}.issuer`}
              minLength={2}
              maxLength={200}
              required
            />
            <Field
              label={t('fields.diploma')}
              name={`qualification${i}.number`}
              maxLength={100}
              required
            />
            <Field label={t('fields.issuedOn')} name={`qualification${i}.issuedOn`} type="date" />
            <DocumentField
              name={`qualification${i}`}
              label={t('fields.diplomaDocument')}
              onBusyChange={track(`qualification${i}`)}
            />
          </div>
        ))}
        <div className="flex flex-wrap gap-3">
          {qualifications < MAX_QUALIFICATIONS ? (
            <button
              type="button"
              onClick={() => setQualifications(qualifications + 1)}
              className={buttonClass('secondary')}
            >
              {t('wizard.addQualification')}
            </button>
          ) : null}
          {qualifications > 1 ? (
            <button
              type="button"
              onClick={() => {
                track(`qualification${qualifications - 1}`)(false);
                setQualifications(qualifications - 1);
              }}
              className={buttonClass('secondary')}
            >
              {t('wizard.removeQualification')}
            </button>
          ) : null}
        </div>
      </fieldset>

      <fieldset {...stepProps(3)}>
        <legend className="text-lg font-semibold">{t('wizard.steps.practice')}</legend>
        <SelectField label={t('fields.specialty')} name="specialty" defaultValue="" required>
          <option value="" disabled>
            {t('fields.choose')}
          </option>
          {SPECIALTIES.map((s) => (
            <option key={s} value={s}>
              {t(`specialties.${s}`)}
            </option>
          ))}
        </SelectField>
        <SelectField label={t('fields.facility')} name="organizationId" defaultValue="" required>
          <option value="" disabled>
            {t('fields.choose')}
          </option>
          {facilities.map((f) => (
            <option key={f.id} value={f.id}>
              {f.name}
            </option>
          ))}
        </SelectField>
        <p className="text-ink-600">{t('wizard.facilityHint')}</p>
        <p className="text-ink-600">{t('wizard.submitHint')}</p>
      </fieldset>

      {missingDocument ? <FormMessage tone="error">{t('document.required')}</FormMessage> : null}
      <div className="flex flex-wrap gap-3">
        {step > 0 ? (
          <button
            type="button"
            onClick={() => {
              setMissingDocument(false);
              setStep(step - 1);
            }}
            className={buttonClass('secondary')}
          >
            {t('wizard.back')}
          </button>
        ) : null}
        {last ? null : (
          <button
            type="button"
            onClick={(event) => goNext(event.currentTarget.form)}
            disabled={busy.size > 0}
            className={buttonClass()}
          >
            {t('wizard.next')}
          </button>
        )}
      </div>
    </ActionForm>
  );
}

/** Early renewal: a new certificate, reviewed while the current registration stays valid. */
export function RenewalForm({ issuer, number }: { issuer: string; number: string }) {
  const t = useTranslations('credentialing');
  const [busy, setBusy] = useState(false);
  return (
    <ActionForm action={submitRenewal} submitLabel={t('renewal.submit')} disabled={busy}>
      <h2 className="text-lg font-semibold">{t('renewal.title')}</h2>
      <p className="text-ink-600">{t('renewal.hint')}</p>
      <Field
        label={t('fields.council')}
        name="renewal.issuer"
        defaultValue={issuer}
        hint={t('renewal.sameRegistration')}
        readOnly
      />
      <Field
        label={t('fields.registrationNumber')}
        name="renewal.number"
        defaultValue={number}
        readOnly
      />
      <Field label={t('fields.issuedOn')} name="renewal.issuedOn" type="date" />
      <Field label={t('fields.expiresOn')} name="renewal.expiresOn" type="date" />
      <DocumentField
        name="renewal"
        label={t('fields.registrationDocument')}
        onBusyChange={setBusy}
      />
    </ActionForm>
  );
}

/** Answer to "more information requested": a new document for one credential under review. */
export function InfoResponseForm({
  credentials,
}: {
  credentials: readonly { id: string; label: string }[];
}) {
  const t = useTranslations('credentialing');
  const [busy, setBusy] = useState(false);
  return (
    <ActionForm action={respondToInfoRequest} submitLabel={t('respond.submit')} disabled={busy}>
      <h2 className="text-lg font-semibold">{t('respond.title')}</h2>
      <p className="text-ink-600">{t('respond.hint')}</p>
      <SelectField label={t('respond.credential')} name="credentialId" defaultValue="" required>
        <option value="" disabled>
          {t('fields.choose')}
        </option>
        {credentials.map((c) => (
          <option key={c.id} value={c.id}>
            {c.label}
          </option>
        ))}
      </SelectField>
      <DocumentField name="response" label={t('respond.document')} onBusyChange={setBusy} />
      <TextAreaField label={t('respond.note')} name="note" maxLength={500} />
    </ActionForm>
  );
}
