import { getFormatter, getTranslations } from 'next-intl/server';

import { IssueForm } from '@/components/billing/IssueForm';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

interface Issue {
  id: string;
  kind:
    | 'amount_mismatch'
    | 'unknown_reference'
    | 'stale_payment'
    | 'refund_due'
    | 'stale_refund'
    | 'refund_failed'
    | 'conflicting_event';
  created_at: string;
  invoice_number: string | null;
  organization_name: string | null;
  total_xaf: number | null;
  invoice_status: string | null;
}

/** The reconciliation queue (Step 5.4): what the daily job and the webhooks could not match. */
export default async function BillingIssuesPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations('billing');
  const format = await getFormatter();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('billing_issues');
  const issues = error ? null : (data as Issue[]);

  return (
    <>
      <PageHeader title={t('issues.title')} intro={t('issues.intro')} icon="alert" />
      <div className="mx-auto max-w-4xl space-y-4 px-4 py-8">
        {issues === null ? (
          <p className="text-sm text-red-700">{t('error.tryAgain')}</p>
        ) : issues.length === 0 ? (
          <EmptyState icon="check" title={t('issues.none')} />
        ) : (
          <ul className="space-y-3">
            {issues.map((q) => (
              <li key={q.id}>
                <Card>
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div>
                      <p className="font-semibold text-ink-900">{t(`issues.kind.${q.kind}`)}</p>
                      <p className="text-sm text-ink-600">
                        {[
                          q.invoice_number,
                          q.organization_name,
                          q.total_xaf === null
                            ? null
                            : t('amount', { amount: format.number(q.total_xaf) }),
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                    <Badge tone="warning">
                      {format.dateTime(new Date(q.created_at), {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                        timeZone: TIME_ZONE,
                      })}
                    </Badge>
                  </div>
                  <div className="mt-3">
                    <IssueForm issueId={q.id} />
                  </div>
                </Card>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
