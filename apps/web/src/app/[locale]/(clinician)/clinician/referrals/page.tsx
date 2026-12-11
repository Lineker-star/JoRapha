import { getFormatter, getTranslations } from 'next-intl/server';

import { StaffReferralCard } from '@/components/orders/OrderLists';
import { buttonClass } from '@/components/ui/Button';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { loadMyReferrals } from '@/lib/orders/load';
import { TIME_ZONE } from '@/lib/scheduling/rules';

/**
 * The clinician's referrals (Step 3.4): the ones they wrote, with their status (close or withdraw), and the ones sent
 * to a facility where they work (accept, decline, book, mark attendance, record the outcome). Each read is audited.
 */
export default async function ClinicianReferralsPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const t = await getTranslations('clinical');
  const format = await getFormatter();
  const [outgoing, incoming] = await Promise.all([
    loadMyReferrals('outgoing'),
    loadMyReferrals('incoming'),
  ]);
  if (!outgoing.ok || !incoming.ok) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <EmptyState
          icon="lock"
          title={t('consultation.mfaTitle')}
          text={t('consultation.needMfa')}
        />
        <p className="mt-4 text-center">
          <Link
            href={`/mfa?next=${encodeURIComponent(`/${locale}/clinician/referrals`)}`}
            className={buttonClass('primary')}
          >
            {t('consultation.mfaAction')}
          </Link>
        </p>
      </div>
    );
  }
  const asOf = format.dateTime(new Date(), { timeStyle: 'short', timeZone: TIME_ZONE });
  return (
    <>
      <PageHeader
        title={t('orders.referrals.title')}
        intro={t('orders.referrals.intro')}
        icon="arrowRight"
      />
      <div className="mx-auto max-w-4xl space-y-10 px-4 py-8">
        <p className="text-sm text-ink-600">
          {t('consultation.asOf', { time: asOf })}{' '}
          <Link href="/clinician/referrals" className="font-medium text-brand-700 underline">
            {t('consultation.refresh')}
          </Link>
        </p>
        <section aria-labelledby="incoming" className="space-y-4">
          <h2 id="incoming" className="text-xl font-bold text-ink-900">
            {t('orders.referrals.incoming')}
          </h2>
          {incoming.value.length === 0 ? (
            <EmptyState icon="arrowRight" title={t('orders.referrals.noIncoming')} />
          ) : (
            incoming.value.map((r) => <StaffReferralCard key={r.id} referral={r} side="receiver" />)
          )}
        </section>
        <section aria-labelledby="outgoing" className="space-y-4">
          <h2 id="outgoing" className="text-xl font-bold text-ink-900">
            {t('orders.referrals.outgoing')}
          </h2>
          {outgoing.value.length === 0 ? (
            <EmptyState
              icon="arrowRight"
              title={t('orders.referrals.noOutgoing')}
              text={t('orders.referrals.noOutgoingText')}
            />
          ) : (
            outgoing.value.map((r) => <StaffReferralCard key={r.id} referral={r} side="referrer" />)
          )}
        </section>
      </div>
    </>
  );
}
