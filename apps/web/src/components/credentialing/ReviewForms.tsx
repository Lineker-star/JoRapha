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
  resetUploadLimit,
  respondAffiliation,
  startReview,
  suspendPractitioner,
  verifyProfession,
  withdrawAffiliation,
} from '@/lib/credentialing/actions';
import { type ApprovedRole, type PractitionerStatus, STAFF_ROLES } from '@/lib/credentialing/rules';

import { ActionForm, SelectField, TextAreaField } from './parts';

function ConfirmDocuments({ documents }: { documents: readonly ReviewDocument[] }) {
  const t = useTranslations('credentialing');
  return (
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
  );
}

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
  canApprove = true,
  rejectOnly = false,
  matches = [],
  hidden,
  documents,
}: {
  renewal: boolean;
  /** Waiting for the applicant: the application can only be rejected. */
  rejectOnly?: boolean;
  /** People with the same registration number: approving needs an explanation. */
  matches?: readonly string[];
  canApprove?: boolean;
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
        {canApprove && !rejectOnly ? (
          <option value="approve">{t('decisions.approve')}</option>
        ) : null}
        {renewal || rejectOnly ? null : (
          <option value="request_info">{t('decisions.request_info')}</option>
        )}
        <option value="reject">{t('decisions.reject')}</option>
      </SelectField>
      {decision === 'approve' ? (
        <>
          <p className="text-ink-600">{t('review.approveHint')}</p>
          <ConfirmDocuments documents={documents} />
          <Field
            label={t('review.source')}
            hint={t('review.sourceHint')}
            name="source"
            minLength={3}
            maxLength={300}
            required
          />
          <Field label={t('review.expiresOn')} name="expiresOn" type="date" required />
          {matches.length > 0 ? (
            <>
              {matches.map((m) => (
                <input key={m} type="hidden" name="match" value={m} />
              ))}
              <TextAreaField
                label={t('review.matchReason')}
                name="matchReason"
                minLength={10}
                maxLength={1000}
                required
              />
            </>
          ) : null}
        </>
      ) : null}
      {renewal && decision === 'reject' ? (
        <p className="rounded-lg bg-amber-50 p-3">
          {canApprove ? t('renewal.rejectHint') : t('renewal.rejectClosedHint')}
        </p>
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

/** Give it key={fileVersion}, like ReviewActions. Without canApprove it can only be closed (rejected). */
export function RenewalActions({
  credentialId,
  fileVersion,
  label,
  canApprove,
}: {
  canApprove: boolean;
  credentialId: string;
  fileVersion: string;
  label: string;
}) {
  return (
    <DecisionForm
      renewal
      canApprove={canApprove}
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
  canActivate,
  canApprove,
  matches,
  approvedRoles,
  verifiedProfession,
  verifiedDocuments,
  name,
}: {
  /** Approved by the clinical lead. Empty = nobody can be activated. */
  approvedRoles: readonly ApprovedRole[];
  /** Code of the latest recorded profession, or null. */
  verifiedProfession: string | null;
  verifiedDocuments: readonly ReviewDocument[];
  /** Legal name, shown in the confirmation. */
  name: string;
  /** False when another file with the same registration number blocks approval. */
  canApprove: boolean;
  matches: readonly string[];
  /** The facility confirmed and is still listed (the database checks again). */
  canActivate: boolean;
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
  if (status === 'verified' && !canActivate) {
    return <p className="text-ink-600">{t('review.cannotActivate')}</p>;
  }
  if (status === 'verified' && approvedRoles.length === 0) {
    return <p className="text-ink-600">{t('review.noApprovedRoles')}</p>;
  }
  if (status === 'verified') {
    const professions = [...new Map(approvedRoles.map((a) => [a.profession, a.label]))];
    const roles = approvedRoles.filter((a) => a.profession === verifiedProfession);
    const label = roles[0]?.label;
    return (
      <div className="space-y-8">
        <ActionForm action={verifyProfession} submitLabel={t('profession.submit')} tone="secondary">
          {hidden}
          <p className="text-ink-600">{t('profession.hint')}</p>
          <SelectField label={t('profession.label')} name="profession" defaultValue="" required>
            <option value="" disabled>
              {t('fields.choose')}
            </option>
            {professions.map(([code, text]) => (
              <option key={code} value={code}>
                {text}
              </option>
            ))}
          </SelectField>
          <Field
            label={t('review.source')}
            hint={t('review.sourceHint')}
            name="professionSource"
            minLength={3}
            maxLength={300}
            required
          />
          <ConfirmDocuments documents={verifiedDocuments} />
        </ActionForm>
        {label ? (
          <ActionForm action={activatePractitioner} submitLabel={t('review.activate')}>
            {hidden}
            <p className="text-ink-600">{t('review.activateHint')}</p>
            <SelectField
              label={t('review.professionRole')}
              name="professionRole"
              defaultValue=""
              required
            >
              <option value="" disabled>
                {t('fields.choose')}
              </option>
              {roles.map((a) => (
                <option key={a.role} value={`${a.profession}:${a.role}`}>
                  {t('review.professionRoleOption', {
                    profession: a.label,
                    role: t(`roles.${a.role}`),
                  })}
                </option>
              ))}
            </SelectField>
            <label className="flex min-h-12 items-center gap-3">
              <input
                type="checkbox"
                name="confirm"
                value="yes"
                required
                className="h-5 w-5 shrink-0"
              />
              <span>{t('profession.confirm', { name, profession: label })}</span>
            </label>
          </ActionForm>
        ) : (
          <p className="text-ink-600">{t('profession.needed')}</p>
        )}
      </div>
    );
  }
  if (status !== 'under_review' && status !== 'more_info_requested') {
    return <p className="text-ink-600">{t('review.nothingToDo')}</p>;
  }
  const waiting = status === 'more_info_requested';

  return (
    <div className="space-y-4">
      {waiting ? <p className="text-ink-600">{t('review.waitingHint')}</p> : null}
      <DecisionForm
        key={status}
        renewal={false}
        rejectOnly={waiting}
        canApprove={canApprove}
        matches={matches}
        hidden={hidden}
        documents={documents}
      />
    </div>
  );
}

/** Separate from every other decision: needs a reason and an explicit confirmation. */
export function SuspendForm({ practitionerId, name }: { practitionerId: string; name: string }) {
  const t = useTranslations('credentialing');
  return (
    <ActionForm action={suspendPractitioner} submitLabel={t('suspend.submit')} tone="danger">
      <input type="hidden" name="practitionerId" value={practitionerId} />
      <p className="text-ink-600">{t('suspend.hint')}</p>
      <TextAreaField
        label={t('review.reason')}
        name="reason"
        minLength={3}
        maxLength={500}
        required
      />
      <label className="flex min-h-12 items-center gap-3">
        <input type="checkbox" name="confirm" value="yes" required className="h-5 w-5 shrink-0" />
        <span>{t('suspend.confirm', { name })}</span>
      </label>
    </ActionForm>
  );
}

export function ResetUploadsForm({ practitionerId }: { practitionerId: string }) {
  const t = useTranslations('credentialing');
  return (
    <ActionForm action={resetUploadLimit} submitLabel={t('uploadReset.submit')} tone="secondary">
      <input type="hidden" name="practitionerId" value={practitionerId} />
      <p className="text-ink-600">{t('uploadReset.hint')}</p>
      <Field label={t('uploadReset.reason')} name="reason" minLength={3} maxLength={500} required />
    </ActionForm>
  );
}

export function WithdrawForm({ affiliationId }: { affiliationId: string }) {
  const t = useTranslations('credentialing');
  return (
    <ActionForm action={withdrawAffiliation} submitLabel={t('affiliation.withdraw')} tone="danger">
      <input type="hidden" name="affiliationId" value={affiliationId} />
      <Field
        label={t('affiliation.withdrawReason')}
        name="reason"
        minLength={3}
        maxLength={500}
        required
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

export function EndStaffForm({ roleId, summary }: { roleId: string; summary: string }) {
  const t = useTranslations('credentialing');
  return (
    <ActionForm action={endStaffRole} submitLabel={t('staff.end')} tone="danger">
      <input type="hidden" name="roleId" value={roleId} />
      <p className="text-sm">{t('staff.endSummary', { summary })}</p>
      <Field label={t('staff.reason')} name="reason" minLength={3} maxLength={500} required />
    </ActionForm>
  );
}
