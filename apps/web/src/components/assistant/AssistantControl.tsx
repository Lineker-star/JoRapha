import { getFormatter, getTranslations } from 'next-intl/server';

import { ContentForm, inputClass } from '@/components/content/ContentForm';
import { Badge, Card, EmptyState, PageHeader } from '@/components/ui/Card';
import { approvePolicy, releaseHold, setFlag } from '@/lib/assistant/actions';
import { overviewSchema } from '@/lib/assistant/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const OUTCOMES = ['answer', 'abstain', 'refuse', 'escalate', 'unavailable', 'unfinished'] as const;

/** Kill switch, prompt policy and counts, for the platform admin and the clinical reviewers (Step 6.1). */
export async function AssistantControl() {
  const t = await getTranslations('assistant.control');
  const format = await getFormatter();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('ai_overview');
  if (error && error.message !== 'NOT_ALLOWED') throw new Error('could not read the assistant');
  const label = 'block text-sm font-semibold text-ink-900';
  const header = <PageHeader title={t('title')} intro={t('intro')} icon="message" />;
  if (error)
    return (
      <>
        {header}
        <div className="mx-auto max-w-4xl px-4 py-8">
          <EmptyState icon="lock" title={t('notAllowed')} />
        </div>
      </>
    );
  const view = overviewSchema.parse(data);
  const day = (value: string) =>
    format.dateTime(new Date(value), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: TIME_ZONE,
    });

  return (
    <>
      {header}
      <div className="mx-auto max-w-4xl space-y-6 px-4 py-8">
        {view.flags.map((f) => (
          <Card key={f.key}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">{t(`flag.${f.key}`)}</h2>
              <Badge tone={f.enabled ? 'accent' : 'neutral'}>
                {f.enabled ? t('on') : t('off')}
              </Badge>
            </div>
            <p className="mt-1 mb-4 text-sm text-ink-600">
              {t('changed', { date: day(f.changed_at), reason: f.reason })}
            </p>
            {f.clinical_hold ? (
              <div className="mb-4 space-y-3 rounded-xl bg-amber-50 p-4 text-amber-900">
                <p className="font-semibold">{t('hold')}</p>
                {view.can_approve ? (
                  <ContentForm
                    action={releaseHold}
                    hidden={{ key: f.key }}
                    submitLabel={t('release')}
                    doneMessage={t('saved')}
                    tone="secondary"
                  >
                    <label className={label}>
                      {t('reason')}
                      <input
                        name="reason"
                        required
                        minLength={5}
                        maxLength={300}
                        className={inputClass}
                      />
                    </label>
                  </ContentForm>
                ) : null}
              </div>
            ) : null}
            {f.enabled || (view.can_enable && !f.clinical_hold) ? (
              <ContentForm
                key={String(f.enabled)}
                action={setFlag}
                hidden={{ key: f.key, enabled: String(!f.enabled) }}
                submitLabel={f.enabled ? t('turnOff') : t('turnOn')}
                doneMessage={t('saved')}
                tone={f.enabled ? 'danger' : 'secondary'}
              >
                <label className={label}>
                  {t('reason')}
                  <input
                    name="reason"
                    required
                    minLength={5}
                    maxLength={300}
                    className={inputClass}
                  />
                </label>
              </ContentForm>
            ) : null}
          </Card>
        ))}

        <Card>
          <h2 className="text-lg font-semibold">{t('counts')}</h2>
          <dl className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3">
            {OUTCOMES.map((o) => (
              <div key={o}>
                <dt className="text-sm text-ink-600">{t(`outcome.${o}`)}</dt>
                <dd className="text-xl font-semibold">
                  {format.number(view.last_30_days[o] ?? 0)}
                </dd>
              </div>
            ))}
          </dl>
        </Card>

        {view.policies.map((p) => (
          <Card key={p.version}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-lg font-semibold">{t('policy', { version: p.version })}</h2>
              <Badge tone={p.status === 'approved' ? 'accent' : 'neutral'}>
                {t(`status.${p.status}`)}
              </Badge>
            </div>
            <p className="mt-1 text-sm text-ink-600">{t('model', { model: p.model })}</p>
            {p.approved_on ? (
              <p className="text-sm text-ink-600">
                {t('approved', {
                  date: day(p.approved_on),
                  reference: p.approval_reference ?? '',
                })}
              </p>
            ) : null}
            <pre
              lang="en"
              tabIndex={0}
              className="mt-3 max-h-96 overflow-auto rounded-xl bg-slate-50 p-4 font-sans text-sm whitespace-pre-wrap"
            >
              {p.system_prompt}
            </pre>
            {p.status === 'draft' && view.can_approve ? (
              <div className="mt-4">
                <ContentForm
                  action={approvePolicy}
                  hidden={{ version: String(p.version) }}
                  submitLabel={t('approve')}
                  doneMessage={t('saved')}
                >
                  <label className={label}>
                    {t('reference')}
                    <input
                      name="reference"
                      required
                      minLength={3}
                      maxLength={300}
                      className={inputClass}
                    />
                  </label>
                  <label className="flex min-h-12 items-center gap-3">
                    <input
                      type="checkbox"
                      name="confirmed"
                      value="yes"
                      required
                      className="h-5 w-5 shrink-0"
                    />
                    {t('confirm')}
                  </label>
                </ContentForm>
              </div>
            ) : null}
          </Card>
        ))}
      </div>
    </>
  );
}
