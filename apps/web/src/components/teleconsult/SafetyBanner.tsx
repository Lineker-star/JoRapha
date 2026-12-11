import { getTranslations } from 'next-intl/server';

import { Icon } from '@/components/ui/Icon';

/**
 * Permanent notice above every message thread and call (Concept Note Module 03 safety rule). The facility's own
 * number is shown; national emergency numbers wait for clinical governance (docs/clinical/escalation.md).
 */
export async function SafetyBanner({
  organization,
  phone,
}: {
  organization: string | null;
  phone: string | null;
}) {
  const t = await getTranslations('teleconsult');
  return (
    <div
      role="note"
      className="flex gap-3 rounded-2xl border border-red-300 bg-red-50 p-4 text-red-900"
    >
      <Icon name="alert" className="mt-0.5 h-5 w-5 shrink-0" />
      <div className="space-y-1 text-sm">
        <p className="font-semibold">{t('banner.notEmergency')}</p>
        {phone ? (
          <p>
            {t('banner.facility', { name: organization ?? '' })}{' '}
            <a href={`tel:${phone}`} className="font-semibold underline">
              {phone}
            </a>
          </p>
        ) : null}
      </div>
    </div>
  );
}
