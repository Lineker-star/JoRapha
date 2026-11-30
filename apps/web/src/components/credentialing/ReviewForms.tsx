'use client';

import { useTranslations } from 'next-intl';
import { type ReactNode, useState } from 'react';

import { Field } from '@/components/auth/FormParts';
import {
  activatePractitioner,
  decideRenewal,
  decideReview,
  endStaffRole,
  inviteStaff,
  respondAffiliation,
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

/** A document the reviewer must open and confirm before approving. */
export interface ReviewDocument {
  id: string;
  label: string;
}

/**
 * Decision on an application or a renewal. Approving needs one confirmation per document; the database also
 * checks that this reviewer opened each current version.
 */
function DecisionForm({
  renewal,
  hidden,
  documents,
}: {
  renewal: boolean;
  hidden: ReactNode;
  documents: readonly ReviewDocument[];
}) {
  const t = useTranslations('credentialing');
  const [decision, setDecision] = useState('');
  return (
    <ActionForm action={renewal ? decideRenewal : decideReview} submitLabel={t('review.record')}>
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
        {renewal ? null : <option value="request_info">{t('decisions.request_info')}</option>}
        <option value="reject">{t('decisions.reject')}</option>
      </SelectField>
      {decision === 'approve' ? (
        <>
          <p className="text-ink-600">{t('review.approveHint')}</p>
          <fieldset className="space-y-2">
            <legend className="text-sm font-medium">{t('review.confirmTitle')}</legend>
            {documents.map((d) => (
              <label key={d.id} className="flex min-h-12 items-center gap-3">
                <input
                  type="checkbox"
                  name="confirmed"
                  value={d.id}
                  required
                  className="h-5 w-5 shrink-0"
                />
                <span>{d.label}</span>
              </label>
            ))}
          </fieldset>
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

/** Give it key={fileVersion}, like ReviewActions. */
export function RenewalActions({
  credentialId,
  fileVersion,
  label,
}: {
  credentialId: string;
  fileVersion: string;
  label: string;
}) {
  return (
    <DecisionForm
      renewal
      documents={[{ id: credentialId, label }]}
      hidden={
        <>
          <input type="hidden" name="credentialId" value={credentialId} />
          <input type="hidden" name="fileVersion" value={fileVersion} />
        </>
      }
    />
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
  documents,
}: {
  practitionerId: string;
  status: PractitionerStatus;
  fileVersion: string;
  documents: readonly ReviewDocument[];
}) {
  const t = useTranslations('credentialing');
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

  return <DecisionForm key={status} renewal={false} hidden={hidden} documents={documents} />;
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
    <ActionForm action={inviteStaff} submitLabel={t('staff.add')} tone="secondary">
      <input type="hidden" name="practitionerId" value={practitionerId} />
      <input type="hidden" name="organizationId" value={organizationId} />
      <RoleSelect />
    </ActionForm>
  );
}

/** Accept or decline a request; declining needs a reason. */
export function AffiliationForm({ affiliationId }: { affiliationId: string }) {
  const t = useTranslations('credentialing');
  const [answer, setAnswer] = useState('');
  return (
    <ActionForm
      action={respondAffiliation}
      submitLabel={t('affiliation.submit')}
      tone={answer === 'decline' ? 'danger' : 'primary'}
    >
      <input type="hidden" name="affiliationId" value={affiliationId} />
      <SelectField
        label={t('affiliation.answer')}
        name="answer"
        value={answer}
        onChange={(event) => setAnswer(event.target.value)}
        required
      >
        <option value="" disabled>
          {t('fields.choose')}
        </option>
        <option value="accept">{t('affiliation.accept')}</option>
        <option value="decline">{t('affiliation.decline')}</option>
      </SelectField>
      {answer === 'decline' ? (
        <Field
          label={t('affiliation.reason')}
          name="reason"
          minLength={3}
          maxLength={500}
          required
        />
      ) : null}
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
