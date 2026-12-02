'use client';

import { useTranslations } from 'next-intl';

import { Field } from '@/components/auth/FormParts';
import { SelectField } from '@/components/credentialing/parts';
import {
  closeDuplicate,
  decideCorrection,
  decideLink,
  decideMerge,
  proposeMerge,
} from '@/lib/registration/actions';
import { REVIEW_METHODS } from '@/lib/registration/rules';

import { RegForm } from './RegForm';

export function LinkDecisionForms({ linkId, legal }: { linkId: string; legal: boolean }) {
  const t = useTranslations('records');
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <RegForm action={decideLink} submitLabel={t('links.approve')}>
        <input type="hidden" name="linkId" value={linkId} />
        <input type="hidden" name="approve" value="yes" />
        <SelectField label={t('links.method')} name="method" defaultValue="" required>
          <option value="" disabled>
            {'…'}
          </option>
          {REVIEW_METHODS.map((m) => (
            <option key={m} value={m}>
              {t(`links.methods.${m}`)}
            </option>
          ))}
        </SelectField>
        <Field label={t('links.note')} name="note" required minLength={3} maxLength={500} />
        {legal ? <Field label={t('links.validUntil')} name="validUntil" type="date" /> : null}
      </RegForm>
      <RegForm action={decideLink} submitLabel={t('links.reject')} tone="danger">
        <input type="hidden" name="linkId" value={linkId} />
        <input type="hidden" name="approve" value="no" />
        <Field label={t('reason')} name="note" required minLength={3} maxLength={500} />
      </RegForm>
    </div>
  );
}

export function CorrectionDecisionForms({ requestId }: { requestId: string }) {
  const t = useTranslations('records');
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <RegForm action={decideCorrection} submitLabel={t('corrections.apply')}>
        <input type="hidden" name="requestId" value={requestId} />
        <input type="hidden" name="apply" value="yes" />
        <Field label={t('links.note')} name="note" required minLength={3} maxLength={500} />
      </RegForm>
      <RegForm action={decideCorrection} submitLabel={t('corrections.reject')} tone="danger">
        <input type="hidden" name="requestId" value={requestId} />
        <input type="hidden" name="apply" value="no" />
        <Field label={t('reason')} name="note" required minLength={3} maxLength={500} />
      </RegForm>
    </div>
  );
}

export function DuplicateForms({
  candidateId,
  a,
  b,
  aLabel,
  bLabel,
}: {
  candidateId: string;
  a: string;
  b: string;
  aLabel: string;
  bLabel: string;
}) {
  const t = useTranslations('records');
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <RegForm action={closeDuplicate} submitLabel={t('duplicates.notDuplicate')} tone="secondary">
        <input type="hidden" name="candidateId" value={candidateId} />
        <Field label={t('reason')} name="note" required minLength={3} maxLength={500} />
      </RegForm>
      <RegForm action={proposeMerge} submitLabel={t('duplicates.propose')} ids={['requestId']}>
        <input type="hidden" name="a" value={a} />
        <input type="hidden" name="b" value={b} />
        <fieldset className="space-y-2">
          <legend className="text-sm font-medium text-ink-900">{t('duplicates.keep')}</legend>
          {(
            [
              ['a', aLabel],
              ['b', bLabel],
            ] as const
          ).map(([value, label]) => (
            <label key={value} className="flex min-h-12 items-center gap-3">
              <input type="radio" name="keep" value={value} required className="h-5 w-5" />
              <span>{label}</span>
            </label>
          ))}
        </fieldset>
        <Field label={t('reason')} name="reason" required minLength={10} maxLength={500} />
      </RegForm>
    </div>
  );
}

export function MergeDecisionForms({ requestId }: { requestId: string }) {
  const t = useTranslations('records');
  return (
    <div className="grid gap-4 md:grid-cols-2">
      <RegForm action={decideMerge} submitLabel={t('merges.approve')} tone="danger">
        <input type="hidden" name="requestId" value={requestId} />
        <input type="hidden" name="approve" value="yes" />
        <Field label={t('links.note')} name="note" required minLength={3} maxLength={500} />
      </RegForm>
      <RegForm action={decideMerge} submitLabel={t('merges.reject')} tone="secondary">
        <input type="hidden" name="requestId" value={requestId} />
        <input type="hidden" name="approve" value="no" />
        <Field label={t('reason')} name="note" required minLength={3} maxLength={500} />
      </RegForm>
    </div>
  );
}
