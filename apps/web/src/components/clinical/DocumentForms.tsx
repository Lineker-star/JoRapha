'use client';

import { useLocale, useTranslations } from 'next-intl';
import { useState } from 'react';

import {
  amendNote,
  confirmIdentity,
  finishEncounter,
  markEnteredInError,
  recordEntry,
  saveNoteDraft,
} from '@/lib/clinical/actions';
import {
  CRITICALITIES,
  type EntryKind,
  IDENTITY_METHODS,
  VERIFICATION,
} from '@/lib/clinical/rules';

import { ClinForm, SelectField, TextArea, TextField } from './ClinForm';

export interface CodeChoice {
  code: string;
  display_fr: string;
  display_en: string;
  value_type: 'quantity' | 'result' | null;
  unit: string | null;
  min_value: number | null;
  max_value: number | null;
}

/** Wrong-patient protection: nothing can be recorded until the clinician confirms who the patient is. */
export function IdentityForm({ encounterId }: { encounterId: string }) {
  const t = useTranslations('clinical');
  return (
    <ClinForm action={confirmIdentity} submitLabel={t('identity.submit')} hidden={{ encounterId }}>
      <SelectField
        label={t('identity.method')}
        name="method"
        required
        placeholder={t('common.choose')}
        options={IDENTITY_METHODS.map((m) => ({ value: m, label: t(`identity.methods.${m}`) }))}
      />
      <label className="flex min-h-12 items-start gap-3">
        <input
          type="checkbox"
          name="confirmed"
          required
          className="mt-1 h-5 w-5 accent-brand-700"
        />
        <span className="text-ink-900">{t('identity.confirm')}</span>
      </label>
    </ClinForm>
  );
}

function codeLabel(c: CodeChoice, locale: string) {
  return `${locale === 'fr' ? c.display_fr : c.display_en} (${c.code})`;
}

/**
 * One chart entry of the given kind, coded from the governed list (free text only beside a code). With `amendsId` it
 * records a correction of that entry, which needs a reason.
 */
export function EntryForm({
  kind,
  encounterId,
  codes,
  amendsId,
}: {
  kind: EntryKind;
  encounterId: string;
  codes: readonly CodeChoice[];
  amendsId?: string | undefined;
}) {
  const t = useTranslations('clinical');
  const locale = useLocale();
  const [code, setCode] = useState('');
  const selected = codes.find((c) => c.code === code);
  const options = codes.map((c) => ({ value: c.code, label: codeLabel(c, locale) }));

  return (
    <ClinForm
      action={recordEntry}
      submitLabel={amendsId ? t('entry.saveCorrection') : t(`entry.add.${kind}`)}
      ids={['entryId']}
      hidden={{ encounterId, kind, amendsId: amendsId ?? '' }}
      doneMessage={t('entry.saved')}
      className="space-y-3"
    >
      <label className="block">
        <span className="text-sm font-medium text-ink-900">{t(`entry.code.${kind}`)}</span>
        <select
          name="code"
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
          className="mt-1 block min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base focus:border-brand-600 focus:outline-none focus:ring-2 focus:ring-brand-100"
        >
          <option value="" disabled>
            {t('common.choose')}
          </option>
          {options.map((o) => (
            <option key={o.value} value={o.value}>
              {o.label}
            </option>
          ))}
        </select>
      </label>

      {kind === 'observation' && selected?.value_type === 'quantity' ? (
        <TextField
          label={t('entry.value', { unit: selected.unit ?? '' })}
          name="value_quantity"
          type="number"
          step="any"
          required
          min={selected.min_value ?? undefined}
          max={selected.max_value ?? undefined}
          hint={
            selected.min_value !== null && selected.max_value !== null
              ? t('entry.range', { min: selected.min_value, max: selected.max_value })
              : undefined
          }
        />
      ) : null}
      {kind === 'observation' && selected?.value_type === 'result' ? (
        <SelectField
          label={t('entry.result')}
          name="value_result"
          required
          placeholder={t('common.choose')}
          options={['positive', 'negative', 'invalid'].map((r) => ({
            value: r,
            label: t(`entry.results.${r as 'positive'}`),
          }))}
        />
      ) : null}
      {kind === 'condition' || kind === 'allergy' ? (
        <SelectField
          label={t('entry.verification')}
          name="verification_status"
          required
          placeholder={t('common.choose')}
          options={VERIFICATION.map((v) => ({ value: v, label: t(`status.${v}`) }))}
        />
      ) : null}
      {kind === 'condition' ? (
        <TextField label={t('entry.onset')} name="onset_date" type="date" />
      ) : null}
      {kind === 'allergy' ? (
        <>
          <SelectField
            label={t('entry.criticality')}
            name="criticality"
            required
            placeholder={t('common.choose')}
            options={CRITICALITIES.map((c) => ({ value: c, label: t(`status.${c}`) }))}
          />
          <TextField label={t('entry.reaction')} name="reaction" maxLength={200} />
        </>
      ) : null}
      {kind === 'medication' ? (
        <TextField label={t('entry.dosage')} name="dosage_text" maxLength={200} />
      ) : null}
      {kind === 'immunization' ? (
        <>
          <TextField label={t('entry.occurrence')} name="occurrence_date" type="date" />
          <TextField
            label={t('entry.doseNumber')}
            name="dose_number"
            type="number"
            min={1}
            max={20}
          />
        </>
      ) : null}
      <TextField label={t('entry.note')} name="note" maxLength={500} hint={t('entry.noteHint')} />
      {amendsId ? (
        <TextArea
          label={t('entry.reason')}
          name="reason"
          required
          minLength={5}
          maxLength={500}
          rows={2}
        />
      ) : null}
    </ClinForm>
  );
}

/** "Entered in error": the entry stays in the record, marked, with the reason (RULE-04). */
export function InErrorForm({
  kind,
  targetId,
  encounterId,
}: {
  kind: string;
  targetId: string;
  encounterId: string;
}) {
  const t = useTranslations('clinical');
  return (
    <ClinForm
      action={markEnteredInError}
      submitLabel={t('entry.markInError')}
      tone="danger"
      ids={['amendmentId']}
      hidden={{ kind, targetId, encounterId }}
      className="space-y-3"
    >
      <TextArea
        label={t('entry.reason')}
        name="reason"
        required
        minLength={5}
        maxLength={500}
        rows={2}
      />
    </ClinForm>
  );
}

/**
 * The clinician's note for this encounter: saved as a draft as often as needed, then signed. A signed note never
 * changes; corrections are amendments. The note id is created once per note and kept for every save (OFF-004).
 */
export function NoteEditor({
  encounterId,
  draftId,
  draftBody,
}: {
  encounterId: string;
  draftId?: string | undefined;
  draftBody?: string | undefined;
}) {
  const t = useTranslations('clinical');
  const [noteId] = useState(() => draftId ?? crypto.randomUUID());
  return (
    <ClinForm
      action={saveNoteDraft}
      submitLabel={t('notes.saveDraft')}
      tone="secondary"
      hidden={{ encounterId, noteId }}
      extraSubmit={{ label: t('notes.sign'), name: 'sign', value: 'yes', tone: 'primary' }}
      doneMessage={t('notes.saved')}
      resetOnDone={false}
    >
      <TextArea
        label={t('notes.body')}
        name="body"
        required
        rows={8}
        maxLength={20000}
        defaultValue={draftBody}
      />
      <p className="text-sm text-ink-600">{t('notes.signHint')}</p>
    </ClinForm>
  );
}

export function AmendNoteForm({
  encounterId,
  targetId,
  body,
}: {
  encounterId: string;
  targetId: string;
  body: string;
}) {
  const t = useTranslations('clinical');
  return (
    <ClinForm
      action={amendNote}
      submitLabel={t('notes.amend')}
      ids={['newNoteId']}
      hidden={{ encounterId, targetId }}
      className="space-y-3"
    >
      <TextArea
        label={t('notes.body')}
        name="body"
        required
        rows={6}
        maxLength={20000}
        defaultValue={body}
      />
      <TextArea
        label={t('entry.reason')}
        name="reason"
        required
        minLength={5}
        maxLength={500}
        rows={2}
      />
    </ClinForm>
  );
}

export function FinishForm({ encounterId }: { encounterId: string }) {
  const t = useTranslations('clinical');
  return (
    <ClinForm
      action={finishEncounter}
      submitLabel={t('consultation.finish')}
      tone="secondary"
      hidden={{ encounterId }}
    />
  );
}
