'use client';

import { useTranslations } from 'next-intl';

import { Field } from '@/components/auth/FormParts';
import { SelectField } from '@/components/credentialing/parts';
import { Link } from '@/i18n/navigation';
import {
  addEmergencyContact,
  answerAccessRequest,
  endAccess,
  endEmergencyContact,
  giveCareConsent,
  registerDependant,
  registerPatient,
  requestAdultAccess,
  requestCorrection,
  updateContact,
  withdrawCareConsent,
} from '@/lib/registration/actions';
import {
  ADULT_RELATIONSHIPS,
  ADULT_SCOPES,
  APPROVAL_MONTHS,
  BIRTH_PRECISIONS,
  CHILD_BIRTH_PRECISIONS,
  CHILD_RELATIONSHIPS,
  SEXES,
} from '@/lib/registration/rules';

import { RegForm } from './RegForm';

function PersonFields({ requireBirth = false }: { requireBirth?: boolean }) {
  const t = useTranslations('registration');
  return (
    <>
      <Field label={t('fields.familyName')} name="familyName" required maxLength={100} />
      <Field label={t('fields.givenNames')} name="givenNames" required maxLength={150} />
      <Field label={t('fields.birthDate')} name="birthDate" type="date" required={requireBirth} />
      <SelectField
        label={t('fields.birthPrecision')}
        name="birthPrecision"
        defaultValue={requireBirth ? 'exact' : 'unknown'}
      >
        {(requireBirth ? CHILD_BIRTH_PRECISIONS : BIRTH_PRECISIONS).map((p) => (
          <option key={p} value={p}>
            {t(`precision.${p}`)}
          </option>
        ))}
      </SelectField>
      <SelectField label={t('fields.sex')} name="sex" defaultValue="unknown">
        {SEXES.map((s) => (
          <option key={s} value={s}>
            {t(`sex.${s}`)}
          </option>
        ))}
      </SelectField>
      <Field label={t('fields.village')} name="village" maxLength={150} />
    </>
  );
}

export function RegisterForm({ noticeVersion }: { noticeVersion: string }) {
  const t = useTranslations('registration');
  const l = useTranslations('locales');
  return (
    <RegForm action={registerPatient} submitLabel={t('register.submit')} ids={['patientId', 'key']}>
      <PersonFields />
      <Field
        label={t('fields.phone')}
        hint={t('fields.phoneHint')}
        name="phone"
        type="tel"
        autoComplete="tel"
      />
      <Field label={t('fields.district')} name="district" maxLength={100} />
      <Field label={t('fields.region')} name="region" maxLength={100} />
      <SelectField label={t('fields.language')} name="language" defaultValue="fr">
        <option value="fr">{l('fr')}</option>
        <option value="en">{l('en')}</option>
      </SelectField>
      <input type="hidden" name="noticeVersion" value={noticeVersion} />
      <label className="flex min-h-12 items-start gap-3">
        <input
          type="checkbox"
          name="noticeAccepted"
          value="yes"
          required
          className="mt-1 h-5 w-5"
        />
        <span>
          {t('register.accept', { version: noticeVersion })}{' '}
          <Link href="/privacy" className="font-medium text-brand-700 underline" target="_blank">
            {t('register.readNotice')}
          </Link>
        </span>
      </label>
    </RegForm>
  );
}

export function ContactForm({
  patientId,
  phone,
  language,
  village,
  district,
  region,
}: {
  patientId: string;
  phone: string | null;
  language: string | null;
  village: string | null;
  district: string | null;
  region: string | null;
}) {
  const t = useTranslations('registration');
  const l = useTranslations('locales');
  return (
    <RegForm action={updateContact} submitLabel={t('profile.saveContact')} tone="secondary">
      <input type="hidden" name="patientId" value={patientId} />
      <Field label={t('fields.phone')} name="phone" type="tel" defaultValue={phone ?? ''} />
      <SelectField
        label={t('fields.language')}
        name="language"
        defaultValue={language === 'en' ? 'en' : 'fr'}
      >
        <option value="fr">{l('fr')}</option>
        <option value="en">{l('en')}</option>
      </SelectField>
      <Field
        label={t('fields.village')}
        name="village"
        defaultValue={village ?? ''}
        maxLength={150}
      />
      <Field
        label={t('fields.district')}
        name="district"
        defaultValue={district ?? ''}
        maxLength={100}
      />
      <Field label={t('fields.region')} name="region" defaultValue={region ?? ''} maxLength={100} />
    </RegForm>
  );
}

export function CorrectionForm({ patientId }: { patientId: string }) {
  const t = useTranslations('registration');
  return (
    <RegForm
      action={requestCorrection}
      submitLabel={t('profile.askCorrection')}
      ids={['requestId']}
      tone="secondary"
    >
      <p className="text-ink-600">{t('profile.correctionHint')}</p>
      <input type="hidden" name="patientId" value={patientId} />
      <Field label={t('fields.familyName')} name="familyName" maxLength={100} />
      <Field label={t('fields.givenNames')} name="givenNames" maxLength={150} />
      <Field label={t('fields.birthDate')} name="birthDate" type="date" />
      <SelectField label={t('fields.birthPrecision')} name="birthPrecision" defaultValue="exact">
        {BIRTH_PRECISIONS.filter((p) => p !== 'unknown').map((p) => (
          <option key={p} value={p}>
            {t(`precision.${p}`)}
          </option>
        ))}
      </SelectField>
      <SelectField label={t('fields.sex')} name="sex" defaultValue="">
        <option value="">{t('fields.choose')}</option>
        {SEXES.map((s) => (
          <option key={s} value={s}>
            {t(`sex.${s}`)}
          </option>
        ))}
      </SelectField>
      <Field label={t('fields.reason')} name="reason" required minLength={3} maxLength={500} />
    </RegForm>
  );
}

export function GiveConsentForm({
  patientId,
  noticeVersion,
  grantorLinkId,
}: {
  patientId: string;
  noticeVersion: string;
  grantorLinkId?: string;
}) {
  const t = useTranslations('registration');
  return (
    <RegForm action={giveCareConsent} submitLabel={t('consent.give')} ids={['consentId']}>
      <input type="hidden" name="patientId" value={patientId} />
      <input type="hidden" name="noticeVersion" value={noticeVersion} />
      {grantorLinkId ? <input type="hidden" name="grantorLinkId" value={grantorLinkId} /> : null}
    </RegForm>
  );
}

export function WithdrawConsentForm({
  consentId,
  grantorLinkId,
  patientId,
}: {
  consentId: string;
  grantorLinkId?: string;
  patientId?: string;
}) {
  const t = useTranslations('registration');
  return (
    <RegForm
      action={withdrawCareConsent}
      submitLabel={t('consent.withdraw')}
      ids={['withdrawalId']}
      tone="danger"
    >
      <p className="text-ink-600">{t('consent.withdrawHint')}</p>
      <input type="hidden" name="consentId" value={consentId} />
      {grantorLinkId ? <input type="hidden" name="grantorLinkId" value={grantorLinkId} /> : null}
      {patientId ? <input type="hidden" name="patientId" value={patientId} /> : null}
      <Field label={t('fields.reason')} name="reason" required minLength={3} maxLength={500} />
    </RegForm>
  );
}

export function AddContactForm({ patientId }: { patientId: string }) {
  const t = useTranslations('registration');
  return (
    <RegForm
      action={addEmergencyContact}
      submitLabel={t('contacts.add')}
      ids={['contactId']}
      tone="secondary"
    >
      <input type="hidden" name="patientId" value={patientId} />
      <Field label={t('fields.name')} name="name" required maxLength={150} />
      <Field label={t('fields.phone')} name="phone" type="tel" required />
      <Field label={t('fields.relationship')} name="relationship" maxLength={50} />
    </RegForm>
  );
}

export function EndContactForm({ contactId }: { contactId: string }) {
  const t = useTranslations('registration');
  return (
    <RegForm
      action={endEmergencyContact}
      submitLabel={t('contacts.remove')}
      tone="danger"
      className="inline"
    >
      <input type="hidden" name="contactId" value={contactId} />
    </RegForm>
  );
}

export function AnswerRequestForms({ requestId }: { requestId: string }) {
  const t = useTranslations('registration');
  return (
    <div className="space-y-3">
      <RegForm action={answerAccessRequest} submitLabel={t('access.approve')}>
        <input type="hidden" name="requestId" value={requestId} />
        <input type="hidden" name="approve" value="yes" />
        <SelectField label={t('access.months')} name="months" defaultValue="6">
          {APPROVAL_MONTHS.map((m) => (
            <option key={m} value={m}>
              {t('access.monthsOption', { count: m })}
            </option>
          ))}
        </SelectField>
      </RegForm>
      <RegForm action={answerAccessRequest} submitLabel={t('access.decline')} tone="secondary">
        <input type="hidden" name="requestId" value={requestId} />
        <input type="hidden" name="approve" value="no" />
      </RegForm>
    </div>
  );
}

export function EndAccessForm({ linkId }: { linkId: string }) {
  const t = useTranslations('registration');
  return (
    <RegForm action={endAccess} submitLabel={t('access.end')} tone="danger">
      <p className="text-ink-600">{t('access.endHint')}</p>
      <input type="hidden" name="linkId" value={linkId} />
    </RegForm>
  );
}

export function ChildForm({ noticeVersion }: { noticeVersion: string }) {
  const t = useTranslations('registration');
  return (
    <RegForm
      action={registerDependant}
      submitLabel={t('caregiver.submitChild')}
      ids={['patientId', 'key', 'linkId']}
      tone="secondary"
    >
      <p className="text-ink-600">{t('caregiver.addChildHint')}</p>
      <input type="hidden" name="noticeVersion" value={noticeVersion} />
      <SelectField label={t('fields.relationship')} name="relationship" defaultValue="parent">
        {CHILD_RELATIONSHIPS.map((r) => (
          <option key={r} value={r}>
            {t(`relationship.${r}`)}
          </option>
        ))}
      </SelectField>
      <PersonFields requireBirth />
    </RegForm>
  );
}

export function AdultRequestForm() {
  const t = useTranslations('registration');
  return (
    <RegForm
      action={requestAdultAccess}
      submitLabel={t('caregiver.submitAdult')}
      ids={['requestId']}
      tone="secondary"
      doneMessage={t('caregiver.sent')}
    >
      <p className="text-ink-600">{t('caregiver.askAdultHint')}</p>
      <Field
        label={t('caregiver.joraphaId')}
        name="joraphaId"
        required
        autoCapitalize="characters"
      />
      <Field label={t('caregiver.familyName')} name="familyName" required maxLength={100} />
      <SelectField label={t('fields.relationship')} name="relationship" defaultValue="spouse">
        {ADULT_RELATIONSHIPS.map((r) => (
          <option key={r} value={r}>
            {t(`relationship.${r}`)}
          </option>
        ))}
      </SelectField>
      <fieldset className="space-y-2">
        <legend className="text-sm font-medium text-ink-900">{t('caregiver.scopes')}</legend>
        {ADULT_SCOPES.map((s) => (
          <label key={s} className="flex min-h-12 items-center gap-3">
            <input
              type="checkbox"
              name="scopes"
              value={s}
              defaultChecked={s === 'view_record'}
              className="h-5 w-5"
            />
            <span>{t(`scope.${s}`)}</span>
          </label>
        ))}
      </fieldset>
    </RegForm>
  );
}
