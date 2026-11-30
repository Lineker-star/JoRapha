'use client';

import { useTranslations } from 'next-intl';
import { useState } from 'react';

import { Field } from '@/components/auth/FormParts';
import {
  activatePractitioner,
  addStaffRole,
  decideReview,
  endStaffRole,
  startReview,
} from '@/lib/credentialing/actions';
import { type PractitionerStatus, STAFF_ROLES } from '@/lib/credentialing/rules';

import { ActionForm, SelectField, TextAreaField } from './parts';

function RoleSelect() {
  const t = useTranslations('credentialing');
  return (
    <SelectField label={t('fields.role')} name="role" defaultValue="" required>
      <option value="" disabled>
        {t('fields.choose')}
      </option>
      {STAFF_ROLES.map((r) => (
        <option key={r} value={r}>
          {t(`roles.${r}`)}
        </option>
      ))}
    </SelectField>
  );
}

/**
 * The one action available to a reviewer for the practitioner's current status. Give it key={fileVersion}: when the
 * file changes, everything typed for the earlier version is dropped. The database refuses outdated versions.
 */
export function ReviewActions({
  practitionerId,
  status,
  fileVersion,
}: {
  practitionerId: string;
  status: PractitionerStatus;
  fileVersion: string;
}) {
  const t = useTranslations('credentialing');
  const [decision, setDecision] = useState('');
  const hidden = (
    <>
      <input type="hidden" name="practitionerId" value={practitionerId} />
      <input type="hidden" name="fileVersion" value={fileVersion} />
    </>
  );

  if (status === 'applied') {
    return (
      <ActionForm key={status} action={startReview} submitLabel={t('review.start')}>
        {hidden}
      </ActionForm>
    );
  }
  if (status === 'verified') {
    return (
      <ActionForm key={status} action={activatePractitioner} submitLabel={t('review.activate')}>
        {hidden}
        <p className="text-ink-600">{t('review.activateHint')}</p>
        <RoleSelect />
      </ActionForm>
    );
  }
  if (status !== 'under_review') return <p className="text-ink-600">{t('review.nothingToDo')}</p>;

  return (
    <ActionForm key={status} action={decideReview} submitLabel={t('review.record')}>
      {hidden}
      <SelectField
        label={t('review.decision')}
        name="decision"
        value={decision}
        onChange={(event) => setDecision(event.target.value)}
        required
      >
        <option value="" disabled>
          {t('fields.choose')}
        </option>
        <option value="approve">{t('decisions.approve')}</option>
        <option value="request_info">{t('decisions.request_info')}</option>
        <option value="reject">{t('decisions.reject')}</option>
      </SelectField>
      {decision === 'approve' ? (
        <>
          <p className="text-ink-600">{t('review.approveHint')}</p>
          <Field
            label={t('review.source')}
            hint={t('review.sourceHint')}
            name="source"
            minLength={3}
            maxLength={300}
            required
          />
          <Field label={t('review.expiresOn')} name="expiresOn" type="date" required />
        </>
      ) : null}
      <TextAreaField
        label={decision === 'approve' ? t('review.notes') : t('review.reason')}
        name="notes"
        maxLength={decision === 'approve' ? 1000 : 500}
        required={decision !== 'approve'}
      />
    </ActionForm>
  );
}

export function AddStaffForm({
  practitionerId,
  organizationId,
}: {
  practitionerId: string;
  organizationId: string;
}) {
  const t = useTranslations('credentialing');
  return (
    <ActionForm action={addStaffRole} submitLabel={t('staff.add')} tone="secondary">
      <input type="hidden" name="practitionerId" value={practitionerId} />
      <input type="hidden" name="organizationId" value={organizationId} />
      <RoleSelect />
    </ActionForm>
  );
}

export function EndStaffForm({ roleId }: { roleId: string }) {
  const t = useTranslations('credentialing');
  return (
    <ActionForm action={endStaffRole} submitLabel={t('staff.end')} tone="danger">
      <input type="hidden" name="roleId" value={roleId} />
      <Field label={t('staff.reason')} name="reason" minLength={3} maxLength={500} required />
    </ActionForm>
  );
}
