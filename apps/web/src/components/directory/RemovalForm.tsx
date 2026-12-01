'use client';

import { useTranslations } from 'next-intl';

import { Field } from '@/components/auth/FormParts';
import { ActionForm, SelectField } from '@/components/credentialing/parts';
import { recordCheck, removePlace, restorePlace } from '@/lib/directory/adminActions';
import { CHECK_SOURCES } from '@/lib/directory/status';

export type RemovalStep = 'remove' | 'check' | 'restore';
const actions = { remove: removePlace, check: recordCheck, restore: restorePlace };

/**
 * One step for one place. Give it a key with the place, the removal, the step and the details version: nothing
 * typed or ticked for other details may carry over. The database refuses details that have changed.
 */
export function RemovalForm({
  step,
  locationId,
  removalId,
  version,
  description,
}: {
  step: RemovalStep;
  locationId: string;
  removalId: string | null;
  version: string;
  /** Name, organization, type, address, phone and id: enough to tell two similar places apart. */
  description: string;
}) {
  const t = useTranslations('directoryAdmin.removals');
  const td = useTranslations('directory');
  return (
    <ActionForm
      action={actions[step]}
      submitLabel={t(`steps.${step}`)}
      tone={step === 'remove' ? 'danger' : 'secondary'}
    >
      <input type="hidden" name="locationId" value={locationId} />
      <input type="hidden" name="removalId" value={removalId ?? ''} />
      <input type="hidden" name="version" value={version} />
      <p>{t(`hints.${step}`)}</p>
      {step === 'check' ? (
        <SelectField label={t('source')} name="source" defaultValue="" required>
          <option value="" disabled>
            {t('choose')}
          </option>
          {CHECK_SOURCES.map((s) => (
            <option key={s} value={s}>
              {td(`sources.${s}`)}
            </option>
          ))}
        </SelectField>
      ) : (
        <Field label={t('reason')} name="reason" minLength={3} maxLength={500} required />
      )}
      <label className="flex min-h-12 items-center gap-3">
        <input type="checkbox" name="confirm" value="yes" required className="h-5 w-5 shrink-0" />
        <span>{t(`confirm.${step}`, { place: description })}</span>
      </label>
    </ActionForm>
  );
}
