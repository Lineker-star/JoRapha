import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import { RefundForm } from '@/components/billing/RefundForm';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { myAdminFacilities } from '@/lib/scheduling/facilities';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

interface Row {
  invoice_id: string;
  number: string;
  created_at: string;
  service_date: string;
  patient_name: string;
  appointment_status: string;
  service_xaf: number;
  platform_fee_xaf: number;
  provider_fee_xaf: number;
  total_xaf: number;
  status: 'paid' | 'partially_refunded' | 'refunded';
  paid_at: string | null;
  refunded_xaf: number;
  refund_pending_xaf: number;
}

/**
 * Payments received for my facilities (Step 5.4): each invoice with the service price, the platform fee and the
 * provider fee on separate lines (RULE-11), receipts, and refunds (never more than what is left).
 */
export default async function FacilityPaymentsPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const { userId, roles } = await requireArea('facility', locale);
  if (!roles.includes('facility_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('billing');
  const lang = (await getLocale()) === 'en' ? 'en' : 'fr';
  const format = await getFormatter();
  const facilities = await myAdminFacilities(userId ?? '');
  const supabase = await createSupabaseServerClient();
  const lists = await Promise.all(
    facilities.map((f) =>
      supabase.schema('api').rpc('facility_payments', { p_organization_id: f.id, p_limit: 200 }),
    ),
  );
  const xaf = (n: number) => t('amount', { amount: format.number(n) });
  const when = (iso: string) =>
    format.dateTime(new Date(iso), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: TIME_ZONE,
    });

  return (
    <>
      <PageHeader title={t('facility.title')} intro={t('facility.intro')} icon="file" />
      <div className="mx-auto max-w-5xl space-y-10 px-4 py-8">
        {facilities.length === 0 ? <EmptyState icon="building" title={t('facility.none')} /> : null}
        {facilities.map((f, i) => {
          const answer = lists[i]!;
          const rows = answer.error ? null : (answer.data as Row[]);
          return (
            <section key={f.id} aria-labelledby={`p-${f.id}`} className="space-y-4">
              <h2 id={`p-${f.id}`} className="text-lg font-semibold">
                {f.name}
              </h2>
              {rows === null ? (
                <p className="text-sm text-red-700">{t('error.tryAgain')}</p>
              ) : rows.length === 0 ? (
                <EmptyState icon="file" title={t('facility.empty')} />
              ) : (
                <ul className="space-y-3">
                  {rows.map((r) => {
                    const left = r.total_xaf - r.refunded_xaf - r.refund_pending_xaf;
                    return (
                      <li key={r.invoice_id}>
                        <Card>
                          <div className="flex flex-wrap items-start justify-between gap-2">
                            <div>
                              <p className="font-semibold text-ink-900">
                                {`${r.number} · ${r.patient_name}`}
                              </p>
                              <p className="text-sm text-ink-600">
                                {t('facility.visit', { date: when(r.service_date) })}
                                {r.paid_at
                                  ? ` · ${t('receipt.paidAt', { date: when(r.paid_at) })}`
                                  : ''}
                              </p>
                            </div>
                            <Badge tone={r.status === 'paid' ? 'brand' : 'neutral'}>
                              {t(
                                `status.${r.status === 'partially_refunded' ? 'partiallyRefunded' : r.status}`,
                              )}
                            </Badge>
                          </div>
                          <dl className="mt-3 grid grid-cols-2 gap-x-4 gap-y-1 text-sm sm:grid-cols-4">
                            <div>
                              <dt className="text-ink-600">{t('quote.service')}</dt>
                              <dd className="tabular-nums">{xaf(r.service_xaf)}</dd>
                            </div>
                            <div>
                              <dt className="text-ink-600">{t('quote.platformFee')}</dt>
                              <dd className="tabular-nums">{xaf(r.platform_fee_xaf)}</dd>
                            </div>
                            <div>
                              <dt className="text-ink-600">{t('quote.providerFee')}</dt>
                              <dd className="tabular-nums">{xaf(r.provider_fee_xaf)}</dd>
                            </div>
                            <div>
                              <dt className="text-ink-600">{t('quote.total')}</dt>
                              <dd className="font-semibold tabular-nums">{xaf(r.total_xaf)}</dd>
                            </div>
                          </dl>
                          {r.refunded_xaf > 0 || r.refund_pending_xaf > 0 ? (
                            <p className="mt-2 text-sm text-ink-700">
                              {t('facility.refunds', {
                                done: xaf(r.refunded_xaf),
                                pending: xaf(r.refund_pending_xaf),
                              })}
                            </p>
                          ) : null}
                          {['cancelled', 'declined'].includes(r.appointment_status) && left > 0 ? (
                            <p className="mt-2 rounded-lg bg-amber-50 p-2 text-sm font-medium text-amber-900">
                              {t('facility.refundDue')}
                            </p>
                          ) : null}
                          <div className="mt-3 flex flex-wrap gap-3">
                            <a
                              href={`/${lang}/receipt/${r.invoice_id}`}
                              className="text-sm font-semibold text-brand-700 underline"
                              download
                            >
                              {t('receipt.download')}
                            </a>
                          </div>
                          {left > 0 ? (
                            <details className="mt-3">
                              <summary className="cursor-pointer text-sm font-semibold text-ink-900">
                                {t('refund.title')}
                              </summary>
                              <div className="mt-3">
                                <RefundForm invoiceId={r.invoice_id} maxXaf={left} />
                              </div>
                            </details>
                          ) : null}
                        </Card>
                      </li>
                    );
                  })}
                </ul>
              )}
            </section>
          );
        })}
      </div>
    </>
  );
}
