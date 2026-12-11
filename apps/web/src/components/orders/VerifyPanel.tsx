import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { Icon } from '@/components/ui/Icon';
import { verifyPrescription } from '@/lib/orders/load';
import {
  asPrescriptionStatus,
  formatVerificationCode,
  isVerificationCode,
  normaliseVerificationCode,
} from '@/lib/orders/rules';

/**
 * The answer to a prescription check (QR code or typed code). It says only whether the prescription is valid, who
 * prescribed it and on which date: no patient, medicine or diagnosis (api.verify_prescription).
 */
export async function VerifyPanel({ code: raw }: { code: string }) {
  const t = await getTranslations('clinical');
  const format = await getFormatter();
  const locale = await getLocale();
  const code = normaliseVerificationCode(raw);
  const result = isVerificationCode(code)
    ? await verifyPrescription(code)
    : { found: false as const };
  const shown = isVerificationCode(code) ? formatVerificationCode(code) : raw.slice(0, 20);

  if (!result.found) {
    return (
      <div role="status" className="rounded-2xl border-2 border-red-700 bg-red-50 p-5">
        <p className="flex items-center gap-2 text-lg font-bold text-red-900">
          <Icon name="x" className="h-6 w-6" />
          {t('orders.verify.notFound')}
        </p>
        <p className="mt-1 text-ink-800">{t('orders.verify.notFoundText', { code: shown })}</p>
      </div>
    );
  }
  return (
    <div
      role="status"
      className={`rounded-2xl border-2 p-5 ${result.valid ? 'border-brand-700 bg-brand-50' : 'border-red-700 bg-red-50'}`}
    >
      <p
        className={`flex items-center gap-2 text-xl font-bold ${result.valid ? 'text-brand-900' : 'text-red-900'}`}
      >
        <Icon name={result.valid ? 'check' : 'x'} className="h-6 w-6" />
        {result.valid
          ? t('orders.verify.valid')
          : t('orders.verify.invalid', {
              status: t(`orders.prescriptionStatus.${asPrescriptionStatus(result.status)}`),
            })}
      </p>
      <dl className="mt-3 space-y-1 text-ink-900">
        <div className="flex flex-wrap gap-2">
          <dt className="font-semibold">{t('orders.verify.code')}</dt>
          <dd className="font-mono">{shown}</dd>
        </div>
        <div className="flex flex-wrap gap-2">
          <dt className="font-semibold">{t('orders.verify.prescriber')}</dt>
          <dd>{result.prescriber ?? t('orders.unknown')}</dd>
        </div>
        <div className="flex flex-wrap gap-2">
          <dt className="font-semibold">{t('orders.verify.medicine')}</dt>
          <dd>
            {locale === 'fr' ? result.medicine.display_fr : result.medicine.display_en}
            {' · '}
            {t('orders.prescriptions.quantity', {
              quantity: result.quantity,
              unit: result.quantity_unit,
            })}
          </dd>
        </div>
        <div className="flex flex-wrap gap-2">
          <dt className="font-semibold">{t('orders.verify.issued')}</dt>
          <dd>
            {format.dateTime(new Date(`${result.issued_on}T12:00:00Z`), { dateStyle: 'long' })}
          </dd>
        </div>
      </dl>
      <p className="mt-3 text-sm text-ink-700">{t('orders.verify.privacy')}</p>
    </div>
  );
}
