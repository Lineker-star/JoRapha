'use client';

import { useTranslations } from 'next-intl';

import { Field } from '@/components/auth/FormParts';
import { ActionForm } from '@/components/credentialing/parts';
import { removePlace, restorePlace } from '@/lib/directory/adminActions';

/**
 * Removes a place for safety, or restores it when removalId is given. Give it a key with both ids: a reason or a
 * tick for one place must not carry over to another.
 */
export function RemovalForm({
  locationId,
  removalId,
  name,
}: {
  locationId: string;
  removalId: string | null;
  name: string;
}) {
  const t = useTranslations('directoryAdmin.removals');
  return (
    <ActionForm
      action={removalId ? restorePlace : removePlace}
      submitLabel={t(removalId ? 'restore' : 'remove')}
      tone={removalId ? 'secondary' : 'danger'}
    >
      {removalId ? (
        <input type="hidden" name="removalId" value={removalId} />
      ) : (
        <input type="hidden" name="locationId" value={locationId} />
      )}
      <Field label={t('reason')} name="reason" minLength={3} maxLength={500} required />
      <label className="flex min-h-12 items-center gap-3">
        <input type="checkbox" name="confirm" value="yes" required className="h-5 w-5 shrink-0" />
        <span>{t(removalId ? 'confirmRestore' : 'confirmRemove', { name })}</span>
      </label>
    </ActionForm>
  );
}
