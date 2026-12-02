import { getFormatter, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import {
  CorrectionDecisionForms,
  DuplicateForms,
  LinkDecisionForms,
  MergeDecisionForms,
} from '@/components/registration/ReviewerForms';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const record = z.object({
  patient_id: z.string(),
  jorapha_id: z.string().nullable(),
  name: z.string(),
  birth_date: z.string().nullable().optional(),
  village: z.string().nullable().optional(),
  has_account: z.boolean().optional(),
});
const queueSchema = z.object({
  links: z.array(
    z.object({
      id: z.string(),
      kind: z.enum(['guardian', 'legal_document']),
      relationship: z.string(),
      note: z.string().nullable(),
      caregiver: z.string(),
      patient: z.string(),
      patient_jorapha_id: z.string().nullable(),
      birth_date: z.string().nullable(),
      birth_date_precision: z.string(),
    }),
  ),
  corrections: z.array(
    z.object({
      id: z.string(),
      patient: z.string(),
      patient_jorapha_id: z.string().nullable(),
      current: z.record(z.string(), z.unknown()),
      requested: z.record(z.string(), z.unknown()),
      reason: z.string(),
    }),
  ),
  duplicates: z.array(
    z.object({
      id: z.string(),
      score: z.number(),
      reasons: z.array(z.string()),
      records: z.array(record).length(2),
    }),
  ),
  merges: z.array(
    z.object({
      id: z.string(),
      reason: z.string(),
      mine: z.boolean(),
      source: record,
      target: record,
    }),
  ),
});

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-4">
      <h2 className="text-xl font-semibold">{title}</h2>
      {children}
    </section>
  );
}

/** Records reviewers only (MFA). The queue comes from api.records_review_queue, which audits every opening. */
export default async function RecordsReviewPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const { roles } = await requireArea('admin', locale);
  if (!roles.includes('records_reviewer')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('records');
  const r = await getTranslations('registration');
  const format = await getFormatter();
  const date = (value: string | null | undefined) =>
    value ? format.dateTime(new Date(value), { dateStyle: 'medium' }) : '—';
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('records_review_queue');
  if (error) throw new Error('could not read the queue');
  const queue = queueSchema.parse(data);
  const reasonKey = (code: string) =>
    `duplicates.reasons.${code}` as 'duplicates.reasons.same_name';
  const knownReason = (code: string) => (t.has(reasonKey(code)) ? t(reasonKey(code)) : code);
  const describe = (value: Record<string, unknown>) =>
    Object.entries(value)
      .map(([k, v]) => (k === 'birth_date' ? date(String(v)) : String(v)))
      .join(' · ');
  const recordLabel = (x: z.infer<typeof record>) =>
    t('duplicates.record', {
      name: x.name,
      jorapha: x.jorapha_id ?? '',
      date: date(x.birth_date),
      village: x.village ?? '—',
      account: x.has_account ? t('duplicates.account') : t('duplicates.noAccount'),
    });
  const empty =
    queue.links.length +
      queue.corrections.length +
      queue.duplicates.length +
      queue.merges.length ===
    0;

  return (
    <div className="mx-auto max-w-5xl space-y-10 px-4 py-10">
      <div className="space-y-2">
        <h1 className="text-3xl font-semibold tracking-tight">{t('title')}</h1>
        <p className="text-ink-600">{t('intro')}</p>
      </div>
      {empty ? <p>{t('empty')}</p> : null}

      {queue.links.length ? (
        <Section title={t('links.title')}>
          {queue.links.map((l) => (
            <article key={l.id} className="space-y-3 rounded-2xl border border-slate-200 p-5">
              <p className="font-medium">
                {t('links.item', {
                  caregiver: l.caregiver,
                  patient: l.patient,
                  jorapha: l.patient_jorapha_id ?? '',
                })}
              </p>
              <p>
                {`${t(`links.kind.${l.kind}`)} · ${r(`relationship.${l.relationship as 'parent'}`)}`}
              </p>
              <p>
                {t('links.born', {
                  date: date(l.birth_date),
                  precision: r(`precision.${l.birth_date_precision as 'exact'}`),
                })}
              </p>
              {l.note ? <p className="text-ink-600">{l.note}</p> : null}
              <LinkDecisionForms linkId={l.id} legal={l.kind === 'legal_document'} />
            </article>
          ))}
        </Section>
      ) : null}

      {queue.corrections.length ? (
        <Section title={t('corrections.title')}>
          {queue.corrections.map((c) => (
            <article key={c.id} className="space-y-3 rounded-2xl border border-slate-200 p-5">
              <p className="font-medium">{`${c.patient} (${c.patient_jorapha_id ?? ''})`}</p>
              <p>{t('corrections.current', { value: describe(c.current) })}</p>
              <p>{t('corrections.requested', { value: describe(c.requested) })}</p>
              <p className="text-ink-600">{c.reason}</p>
              <CorrectionDecisionForms requestId={c.id} />
            </article>
          ))}
        </Section>
      ) : null}

      {queue.duplicates.length ? (
        <Section title={t('duplicates.title')}>
          {queue.duplicates.map((d) => {
            const [a, b] = d.records as [z.infer<typeof record>, z.infer<typeof record>];
            return (
              <article
                key={d.id}
                className="space-y-3 rounded-2xl border border-slate-200 p-5"
                data-testid="duplicate"
              >
                <p className="font-medium">
                  {t('duplicates.score', {
                    score: d.score,
                    reasons: d.reasons.map(knownReason).join(', '),
                  })}
                </p>
                <ul className="list-disc space-y-1 pl-5">
                  <li>{recordLabel(a)}</li>
                  <li>{recordLabel(b)}</li>
                </ul>
                <DuplicateForms
                  candidateId={d.id}
                  a={a.patient_id}
                  b={b.patient_id}
                  aLabel={recordLabel(a)}
                  bLabel={recordLabel(b)}
                />
              </article>
            );
          })}
        </Section>
      ) : null}

      {queue.merges.length ? (
        <Section title={t('merges.title')}>
          <p className="text-ink-600">{t('merges.warning')}</p>
          {queue.merges.map((m) => (
            <article key={m.id} className="space-y-3 rounded-2xl border border-slate-200 p-5">
              <p className="font-medium">
                {t('merges.item', {
                  source: `${m.source.name} (${m.source.jorapha_id ?? ''})`,
                  target: `${m.target.name} (${m.target.jorapha_id ?? ''})`,
                  reason: m.reason,
                })}
              </p>
              {m.mine ? <p>{t('merges.mine')}</p> : <MergeDecisionForms requestId={m.id} />}
            </article>
          ))}
        </Section>
      ) : null}
    </div>
  );
}
