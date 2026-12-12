import { getLocale, getTranslations } from 'next-intl/server';

import { Badge, Card } from '@/components/ui/Card';
import type { Prescription } from '@/lib/orders/rules';
import { sendPrescription, withdrawPrescription } from '@/lib/pharmacy/actions';
import { loadParticipating, loadRouting, loadStock } from '@/lib/pharmacy/load';

import { PharmacyForm } from './PharmacyForm';
import { StockLine } from './StockLine';

const LIVE = new Set(['sent', 'validated', 'queried', 'dispensing']);

/**
 * The patient side (Step 5.2): send a valid prescription to a participating pharmacy, with each pharmacy's stock for
 * that medicine shown with its age and source; follow what the pharmacy decided; withdraw to choose another one.
 */
export async function PatientPharmacy({
  patientId,
  prescriptions,
}: {
  patientId: string;
  prescriptions: Prescription[];
}) {
  const t = await getTranslations('pharmacy');
  const locale = (await getLocale()) === 'en' ? 'en' : 'fr';
  const [pharmacies, routing] = await Promise.all([loadParticipating(), loadRouting(patientId)]);
  const sendable = prescriptions.filter((p) => p.status === 'active' && p.valid);
  const items = routing.ok ? routing.value.items : [];
  const stocks = await Promise.all(
    sendable.map((p) => (p.code ? loadStock({ itemCode: p.code.code }) : Promise.resolve(null))),
  );
  return (
    <Card>
      <h2 className="text-lg font-bold text-ink-900">{t('patient.title')}</h2>
      <p className="mt-1 text-sm text-ink-600">{t('patient.intro')}</p>
      {items.length ? (
        <ul className="mt-3 space-y-2">
          {items.map((r) => (
            <li key={r.routing_id} className="rounded-xl border border-slate-200 p-3 text-sm">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="font-semibold text-ink-900">{r.pharmacy}</span>
                <Badge
                  tone={
                    r.status === 'declined'
                      ? 'danger'
                      : r.status === 'queried'
                        ? 'warning'
                        : 'neutral'
                  }
                >
                  {t(`status.${r.status}`)}
                </Badge>
              </div>
              {r.note ? (
                <p className="mt-1 text-ink-800">{t('patient.pharmacyNote', { note: r.note })}</p>
              ) : null}
              {r.dispensed > 0 ? (
                <p className="mt-1 text-ink-700">
                  {t('patient.dispensed', { count: r.dispensed })}
                </p>
              ) : null}
              {r.pharmacy_phone ? (
                <a
                  href={`tel:${r.pharmacy_phone}`}
                  className="mt-1 inline-flex min-h-12 items-center font-semibold text-brand-700 underline"
                >
                  {t('patient.call', { phone: r.pharmacy_phone })}
                </a>
              ) : null}
              {r.status !== 'dispensing' && r.status !== 'completed' && r.status !== 'withdrawn' ? (
                <PharmacyForm
                  action={withdrawPrescription}
                  tone="secondary"
                  hidden={{ routingId: r.routing_id }}
                  submitLabel={t('patient.withdraw')}
                />
              ) : null}
            </li>
          ))}
        </ul>
      ) : null}
      <div className="mt-4 space-y-4">
        {sendable.map((p, i) => {
          const live = items.some((r) => r.prescription_id === p.id && LIVE.has(r.status));
          if (live) return null;
          const stock = stocks[i];
          const name = p.code ? (locale === 'fr' ? p.code.display_fr : p.code.display_en) : p.dose;
          return (
            <div key={p.id} className="rounded-xl border border-slate-200 p-3">
              <p className="font-semibold text-ink-900">{name}</p>
              {stock && stock.ok && stock.value.items.length ? (
                <ul className="mt-2 space-y-1">
                  {stock.value.items.map((s) => (
                    <li key={s.pharmacy_id}>
                      <span className="text-sm font-semibold text-ink-800">{s.pharmacy}</span>
                      <StockLine item={s} />
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="mt-1 text-sm text-ink-600">{t('patient.noStock')}</p>
              )}
              {pharmacies.ok && pharmacies.value.length ? (
                <PharmacyForm
                  action={sendPrescription}
                  idField="routingId"
                  hidden={{ prescriptionId: p.id }}
                  submitLabel={t('patient.send')}
                  doneMessage={t('patient.sent')}
                  className="mt-3 space-y-2"
                >
                  <label
                    className="block text-sm font-semibold text-ink-900"
                    htmlFor={`pharmacy-${p.id}`}
                  >
                    {t('patient.choose')}
                  </label>
                  <select
                    id={`pharmacy-${p.id}`}
                    name="pharmacyId"
                    required
                    defaultValue=""
                    className="min-h-12 w-full rounded-xl border border-slate-300 px-3"
                  >
                    <option value="" disabled>
                      {t('patient.choosePlaceholder')}
                    </option>
                    {pharmacies.value.map((ph) => (
                      <option key={ph.id} value={ph.id}>
                        {ph.name}
                      </option>
                    ))}
                  </select>
                </PharmacyForm>
              ) : (
                <p className="mt-2 text-sm text-ink-600">{t('patient.noPharmacy')}</p>
              )}
            </div>
          );
        })}
        {sendable.length === 0 && items.length === 0 ? (
          <p className="text-ink-600">{t('patient.none')}</p>
        ) : null}
      </div>
    </Card>
  );
}
