import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { notFound } from 'next/navigation';

import { PrintButton } from '@/components/orders/PrintButton';
import { QrCode } from '@/components/orders/QrCode';
import { EmptyState } from '@/components/ui/Card';
import { resolveLocaleParam } from '@/i18n/params';
import { loadLabel } from '@/lib/lab/load';
import { birthLabel } from '@/lib/registration/birth';
import { TIME_ZONE } from '@/lib/scheduling/rules';

export const metadata = {
  robots: { index: false, follow: false },
  referrer: 'no-referrer' as const,
};

/**
 * A specimen label to print and stick on the tube (Step 5.1): the random label code as a QR code and in letters, the
 * test, and enough identity to match the tube to the person at collection. Lab staff or the ordering clinician only.
 */
export default async function LabLabelPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  await resolveLocaleParam(params);
  const { id } = await params;
  if (!/^[0-9a-f-]{36}$/.test(id)) notFound();
  const t = await getTranslations('lab');
  const tr = await getTranslations('registration');
  const locale = (await getLocale()) === 'en' ? 'en' : 'fr';
  const format = await getFormatter();
  const label = await loadLabel(id);
  if (!label.ok || !label.value.label_code) {
    return (
      <div className="mx-auto max-w-md px-4 py-10">
        <EmptyState icon="lock" title={t('label.notAllowed')} text={t('load.text')} />
      </div>
    );
  }
  const r = label.value;
  const name = [r.patient?.family_name?.toUpperCase(), r.patient?.given_names]
    .filter(Boolean)
    .join(' ');
  // As precisely as it is known: "1 January" for a person whose year alone is known would match the wrong tube.
  const born = birthLabel(r.patient?.birth_date, r.patient?.birth_date_precision, (d, o) =>
    format.dateTime(d, o),
  );
  return (
    <div className="mx-auto max-w-sm space-y-4 px-4 py-8">
      <div className="rounded-xl border-2 border-ink-900 p-4 print:border-black">
        <div className="flex items-center gap-4">
          <QrCode
            value={r.label_code ?? ''}
            label={t('label.qr', { code: r.label_code ?? '' })}
            px={110}
          />
          <div className="min-w-0 space-y-1 text-sm">
            <p className="font-mono text-lg font-bold tracking-widest">{r.label_code}</p>
            <p className="font-bold">{name}</p>
            <p>{tr(born.key, born.values)}</p>
            {r.patient?.jorapha_id ? <p>{r.patient.jorapha_id}</p> : null}
            <p>{locale === 'fr' ? r.test.name_fr : r.test.name_en}</p>
            <p>
              {format.dateTime(new Date(r.created_at), {
                dateStyle: 'short',
                timeStyle: 'short',
                timeZone: TIME_ZONE,
              })}
            </p>
          </div>
        </div>
      </div>
      <div className="print:hidden">
        <PrintButton label={t('label.print')} />
      </div>
    </div>
  );
}
