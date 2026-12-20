import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { PatientIdentity } from '@/components/orders/PatientIdentity';
import { PharmacyForm } from '@/components/pharmacy/PharmacyForm';
import { StockLine } from '@/components/pharmacy/StockLine';
import { buttonClass } from '@/components/ui/Button';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { loadCodeLists } from '@/lib/clinical/load';
import { decide, dispense, updateStock } from '@/lib/pharmacy/actions';
import { loadMyPharmacies, loadQueue, loadStock } from '@/lib/pharmacy/load';
import { remaining } from '@/lib/pharmacy/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';

/**
 * The pharmacy's page (Step 5.2): prescriptions sent to THIS pharmacy (validate, query or decline; dispense in part or
 * in full, never more than prescribed) and its stock, updated with the time it was observed (RULE-08).
 */
export default async function PharmacyPage({
  params,
  searchParams,
}: LocaleParams & { searchParams: Promise<{ pharmacy?: string }> }) {
  await resolveLocaleParam(params);
  const t = await getTranslations('pharmacy');
  const locale = (await getLocale()) === 'en' ? 'en' : 'fr';
  const format = await getFormatter();
  const query = await searchParams;
  const mine = await loadMyPharmacies();
  const staff = mine.ok ? mine.value.filter((p) => p.is_staff) : [];
  const pharmacy = staff.find((p) => p.id === query.pharmacy) ?? staff[0] ?? null;
  const [queue, stock, codes] = pharmacy
    ? await Promise.all([
        loadQueue(pharmacy.id, 'open'),
        loadStock({ pharmacyId: pharmacy.id }),
        loadCodeLists().catch(() => null),
      ])
    : [null, null, null];
  const when = (iso: string) =>
    format.dateTime(new Date(iso), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: TIME_ZONE,
    });
  const input =
    'min-h-12 w-full rounded-xl border border-slate-300 px-3 focus-visible:ring-2 focus-visible:ring-brand-700';

  return (
    <>
      <PageHeader
        title={t('portal.title')}
        intro={pharmacy ? pharmacy.name : t('portal.intro')}
        icon="heart"
      />
      <div className="mx-auto max-w-5xl space-y-6 px-4 py-8">
        {staff.length > 1 ? (
          <nav aria-label={t('portal.choose')} className="flex flex-wrap gap-2">
            {staff.map((p) => (
              <Link
                key={p.id}
                href={`/facility/pharmacy?pharmacy=${p.id}`}
                aria-current={p.id === pharmacy?.id ? 'page' : undefined}
                className={buttonClass(p.id === pharmacy?.id ? 'primary' : 'secondary')}
              >
                {p.name}
              </Link>
            ))}
          </nav>
        ) : null}
        {!pharmacy || !queue ? (
          <EmptyState
            icon="lock"
            title={t('portal.noPharmacy')}
            text={t('portal.noPharmacyText')}
          />
        ) : (
          <>
            <section className="space-y-3" aria-labelledby="ph-queue">
              <h2 id="ph-queue" className="text-xl font-bold text-ink-900">
                {t('portal.queue')}
              </h2>
              {!queue.ok ? (
                <EmptyState icon="lock" title={t(`load.${queue.reason}`)} text={t('load.text')} />
              ) : null}
              {queue.ok ? (
                <p className="text-sm text-ink-600">
                  {t('portal.asOf', {
                    time: format.dateTime(new Date(queue.value.as_of), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                      timeZone: 'Africa/Douala',
                    }),
                  })}
                </p>
              ) : null}
              {!queue.ok ? null : queue.value.items.length === 0 ? (
                <EmptyState icon="check" title={t('portal.empty')} text={t('portal.emptyText')} />
              ) : (
                <ul className="space-y-4">
                  {queue.value.items.map((q) => {
                    const left = remaining(q);
                    const med = q.prescription.medicine
                      ? locale === 'fr'
                        ? q.prescription.medicine.display_fr
                        : q.prescription.medicine.display_en
                      : q.prescription.code;
                    return (
                      <li key={q.routing_id}>
                        <Card as="article" className="space-y-3">
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <PatientIdentity person={q.patient} />
                            <Badge tone={q.status === 'queried' ? 'warning' : 'neutral'}>
                              {t(`status.${q.status}`)}
                            </Badge>
                          </div>
                          <div className="rounded-xl bg-slate-50 p-3 text-sm text-ink-800">
                            <p className="text-base font-bold text-ink-900">{med}</p>
                            {q.prescription.allergy_override ? (
                              <p
                                role="alert"
                                className="rounded-lg border-2 border-red-600 bg-red-50 p-2 font-semibold text-red-900"
                              >
                                {t('portal.allergyOverride')}
                              </p>
                            ) : null}
                            <p>{`${q.prescription.dose} · ${q.prescription.route} · ${q.prescription.frequency} · ${t('portal.days', { count: q.prescription.duration_days })}`}</p>
                            <p>
                              {t('portal.quantity', {
                                quantity: q.prescription.quantity,
                                unit: q.prescription.quantity_unit,
                                left,
                              })}
                            </p>
                            {q.prescription.instructions ? (
                              <p>{q.prescription.instructions}</p>
                            ) : null}
                            <p className="text-ink-600">
                              {t('portal.prescriber', {
                                name: q.prescription.prescriber ?? '',
                                date: when(q.prescription.issued_on),
                                code: q.prescription.verification_code,
                              })}
                            </p>
                            {!q.prescription.valid ? (
                              <p role="alert" className="font-semibold text-red-800">
                                {t('portal.notValid')}
                              </p>
                            ) : null}
                          </div>
                          {q.note ? (
                            <p className="text-sm text-ink-700">
                              {t('portal.lastNote', { note: q.note })}
                            </p>
                          ) : null}
                          <div className="flex flex-wrap gap-3">
                            {q.status === 'sent' || q.status === 'queried' ? (
                              <>
                                <PharmacyForm
                                  action={decide}
                                  hidden={{ routingId: q.routing_id, decision: 'validated' }}
                                  submitLabel={t('portal.validate')}
                                />
                                {(['queried', 'declined'] as const).map((d) => (
                                  <PharmacyForm
                                    key={d}
                                    action={decide}
                                    tone={d === 'declined' ? 'danger' : 'secondary'}
                                    hidden={{ routingId: q.routing_id, decision: d }}
                                    submitLabel={t(`portal.${d}`)}
                                  >
                                    <label
                                      htmlFor={`note-${q.routing_id}-${d}`}
                                      className="block text-sm font-semibold text-ink-900"
                                    >
                                      {t('portal.noteRequired')}
                                    </label>
                                    <input
                                      id={`note-${q.routing_id}-${d}`}
                                      name="note"
                                      required
                                      maxLength={500}
                                      className={input}
                                    />
                                  </PharmacyForm>
                                ))}
                              </>
                            ) : null}
                            {(q.status === 'validated' || q.status === 'dispensing') && left > 0 ? (
                              <PharmacyForm
                                action={dispense}
                                idField="dispenseId"
                                hidden={{ routingId: q.routing_id }}
                                submitLabel={t('portal.dispense')}
                                doneMessage={t('portal.dispensed')}
                              >
                                <label
                                  htmlFor={`qty-${q.routing_id}`}
                                  className="block text-sm font-semibold text-ink-900"
                                >
                                  {t('portal.dispenseQuantity', {
                                    left,
                                    unit: q.prescription.quantity_unit,
                                  })}
                                </label>
                                <input
                                  id={`qty-${q.routing_id}`}
                                  name="quantity"
                                  type="number"
                                  min={0.01}
                                  max={left}
                                  step="any"
                                  defaultValue={left}
                                  required
                                  className={input}
                                />
                              </PharmacyForm>
                            ) : null}
                          </div>
                        </Card>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
            <section className="space-y-3" aria-labelledby="ph-stock">
              <h2 id="ph-stock" className="text-xl font-bold text-ink-900">
                {t('portal.stock')}
              </h2>
              <p className="text-sm text-ink-600">{t('portal.stockHelp')}</p>
              <Card>
                {stock && stock.ok && stock.value.items.length ? (
                  <ul className="space-y-2">
                    {stock.value.items.map((s) => (
                      <li key={s.item_code}>
                        <span className="text-sm font-semibold text-ink-900">
                          {s.medicine
                            ? locale === 'fr'
                              ? s.medicine.display_fr
                              : s.medicine.display_en
                            : s.item_code}
                        </span>
                        <StockLine item={s} />
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className="text-ink-600">{t('portal.noStock')}</p>
                )}
                {codes ? (
                  <PharmacyForm
                    action={updateStock}
                    idField="stockId"
                    hidden={{ pharmacyId: pharmacy.id }}
                    submitLabel={t('portal.saveStock')}
                    doneMessage={t('portal.stockSaved')}
                    className="mt-4 grid gap-3 sm:grid-cols-3"
                  >
                    <label className="text-sm font-semibold text-ink-900">
                      {t('portal.medicine')}
                      <select name="itemCode" required defaultValue="" className={input}>
                        <option value="" disabled>
                          {t('portal.chooseMedicine')}
                        </option>
                        {codes.medication.map((c) => (
                          <option key={c.code} value={c.code}>
                            {locale === 'fr' ? c.display_fr : c.display_en}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-sm font-semibold text-ink-900">
                      {t('portal.band')}
                      <select name="band" required defaultValue="available" className={input}>
                        {(['available', 'low', 'out'] as const).map((b) => (
                          <option key={b} value={b}>
                            {t(`band.${b}`)}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label className="text-sm font-semibold text-ink-900">
                      {t('portal.price')}
                      <input name="price" inputMode="numeric" className={input} />
                    </label>
                  </PharmacyForm>
                ) : null}
              </Card>
            </section>
          </>
        )}
      </div>
    </>
  );
}
