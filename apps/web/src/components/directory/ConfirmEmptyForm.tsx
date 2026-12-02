'use client';

import { useTranslations } from 'next-intl';

import { Field } from '@/components/auth/FormParts';
import { ActionForm } from '@/components/credentialing/parts';
import { confirmEmptyDirectory } from '@/lib/directory/adminActions';

/** Give it key={holdId}: a reason typed for one hold must not carry over to another. */
export function ConfirmEmptyForm({ holdId }: { holdId: string }) {
  const t = useTranslations('directoryAdmin');
  return (
    <ActionForm action={confirmEmptyDirectory} submitLabel={t('confirm')} tone="danger">
      <input type="hidden" name="holdId" value={holdId} />
      <p>{t('confirmHint')}</p>
      <Field label={t('reason')} name="reason" minLength={3} maxLength={500} required />
    </ActionForm>
  );
}
