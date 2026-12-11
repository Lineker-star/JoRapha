import { getFormatter, getTranslations } from 'next-intl/server';

import { StaffReferralCard } from '@/components/orders/OrderLists';
import { buttonClass } from '@/components/ui/Button';
import { Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { Link, redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { loadMyReferrals, loadReferralReport } from '@/lib/orders/load';
import { REFERRAL_STATUSES, URGENCIES } from '@/lib/orders/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import { myAdminFacilities } from '@/lib/scheduling/facilities';

/**
 * The facility's referral inbox (Step 3.4): referrals sent to it, with the steps a facility admin may take (accept,
 * decline, book, mark attendance; the outcome is for its clinicians), and the open-referrals report per facility.
 * Admins see the reason and the patient's details, not the clinical summary.
 */
export default async function FacilityReferralsPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const { userId, roles } = await requireArea('facility', locale);
  if (!roles.includes('facility_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('clinical');
  const format = await getFormatter();
  const incoming = await loadMyReferrals('incoming');
  if (!incoming.ok) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <EmptyState
          icon="lock"
          title={t('consultation.mfaTitle')}
          text={t('consultation.needMfa')}
        />
        <p className="mt-4 text-center">
          <Link
            href={`/mfa?next=${encodeURIComponent(`/${locale}/facility/referrals`)}`}
            className={buttonClass('primary')}
          >
            {t('consultation.mfaAction')}
          </Link>
        </p>
      </div>
    );
  }
  const facilities = await myAdminFacilities(userId ?? '');
  const reports = await Promise.all(facilities.map((f) => loadReferralReport(f.id)));
  const when = (v: string) =>
    format.dateTime(new Date(v), { timeStyle: 'short', timeZone: TIME_ZONE });

  return (
    <>
      <PageHeader
        title={t('orders.facility.title')}
        intro={t('orders.facility.intro')}
        icon="arrowRight"
      />
      <div className="mx-auto max-w-4xl space-y-10 px-4 py-8">
        {facilities.map((f, i) => {
          const report = reports[i]!;
          const rows = REFERRAL_STATUSES.filter(
            (s) => (report.incoming[s] ?? 0) > 0 || (report.outgoing[s] ?? 0) > 0,
          );
          return (
            <Card key={f.id}>
              <h2 className="text-lg font-bold text-ink-900">{f.name}</h2>
              <p className="text-sm text-ink-600">
                {t('orders.facility.reportAsOf', { time: when(report.as_of) })}
              </p>
              {URGENCIES.filter((u) => (report.overdue[u] ?? 0) > 0).map((u) => (
                <p
                  key={u}
                  role="alert"
                  className={`mt-3 rounded-lg px-3 py-2 font-semibold ${u === 'routine' ? 'bg-amber-50 text-amber-900' : 'bg-red-50 text-red-900'}`}
                >
                  {t('orders.facility.overdue', {
                    count: report.overdue[u] ?? 0,
                    urgency: t(`orders.urgency.${u}`),
                  })}
                </p>
              ))}
              {rows.length === 0 ? (
                <p className="mt-3 text-ink-700">{t('orders.facility.noOpen')}</p>
              ) : (
                <table className="mt-3 w-full text-left text-sm">
                  <caption className="sr-only">{t('orders.facility.reportCaption')}</caption>
                  <thead>
                    <tr className="border-b border-slate-200">
                      <th scope="col" className="py-2 font-semibold">
                        {t('orders.facility.status')}
                      </th>
                      <th scope="col" className="py-2 font-semibold">
                        {t('orders.facility.received')}
                      </th>
                      <th scope="col" className="py-2 font-semibold">
                        {t('orders.facility.sent')}
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {rows.map((s) => (
                      <tr key={s} className="border-b border-slate-100">
                        <th scope="row" className="py-2 font-medium">
                          {t(`orders.status.${s}`)}
                        </th>
                        <td className="py-2">{report.incoming[s] ?? 0}</td>
                        <td className="py-2">{report.outgoing[s] ?? 0}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              )}
            </Card>
          );
        })}
        <section aria-labelledby="inbox" className="space-y-4">
          <h2 id="inbox" className="text-xl font-bold text-ink-900">
            {t('orders.facility.inbox')}
          </h2>
          {incoming.value.length === 0 ? (
            <EmptyState icon="arrowRight" title={t('orders.referrals.noIncoming')} />
          ) : (
            incoming.value.map((r) => <StaffReferralCard key={r.id} referral={r} side="receiver" />)
          )}
        </section>
      </div>
    </>
  );
}
