import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { Badge, Card } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { type Chart, codeText, noteVersions } from '@/lib/clinical/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';

type Mode = 'clinician' | 'patient';
export type EntryActions = (kind: string, id: string) => ReactNode;

const STATUS_KEYS = new Set([
  'active',
  'inactive',
  'resolved',
  'confirmed',
  'provisional',
  'differential',
  'unconfirmed',
  'completed',
  'not_done',
  'stopped',
  'on_hold',
  'high',
  'low',
  'unable_to_assess',
  'in_progress',
  'finished',
  'entered_in_error',
]);

function statusKey(value: string) {
  return (STATUS_KEYS.has(value) ? value : 'unknown') as 'active';
}

/** Allergies first, in red, whatever else the screen shows (a clinician must never miss them). */
export async function AllergyPanel({
  allergies,
  actions,
}: {
  allergies: Chart['allergies'];
  actions?: EntryActions | undefined;
}) {
  const t = await getTranslations('clinical');
  const locale = await getLocale();
  return (
    <section
      aria-labelledby="allergies-title"
      className="rounded-2xl border-2 border-red-600 bg-red-50 p-5 shadow-card"
      data-testid="allergies"
    >
      <h2 id="allergies-title" className="flex items-center gap-2 text-lg font-bold text-red-800">
        <Icon name="alert" className="h-5 w-5" />
        {t('chart.allergies')}
      </h2>
      {allergies.length === 0 ? (
        <p className="mt-2 font-medium text-red-900">{t('chart.noAllergies')}</p>
      ) : (
        <ul className="mt-3 space-y-2">
          {allergies.map((a) => (
            <li key={a.id} className="rounded-lg bg-white px-3 py-2 ring-1 ring-red-200">
              <p className="font-semibold text-red-900">
                {codeText(a.code, locale)}
                {a.criticality === 'high' ? (
                  <span className="ml-2">
                    <Badge tone="danger">{t('status.high')}</Badge>
                  </span>
                ) : null}
              </p>
              <p className="text-sm text-red-900">
                {[a.reaction, t(`status.${statusKey(a.verification_status)}`)]
                  .filter(Boolean)
                  .join(' · ')}
              </p>
              {actions ? actions('allergy', a.id) : null}
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function Section({
  title,
  icon,
  children,
  empty,
}: {
  title: string;
  icon: 'heart' | 'clipboard' | 'file' | 'shield' | 'history' | 'stethoscope';
  children: ReactNode;
  empty: string | null;
}) {
  return (
    <Card>
      <h2 className="flex items-center gap-2 text-lg font-bold text-ink-900">
        <Icon name={icon} className="h-5 w-5 text-brand-700" />
        {title}
      </h2>
      {empty ? (
        <p className="mt-2 text-ink-600">{empty}</p>
      ) : (
        <div className="mt-3">{children}</div>
      )}
    </Card>
  );
}

/**
 * The longitudinal chart. Clinicians see codes and statuses; patients and caregivers see the same facts in plain words.
 * Entries replaced by a correction or marked "entered in error" are not shown as current: the amendment history lists
 * them with author and reason (RULE-04).
 */
export async function ChartView({
  chart,
  mode,
  actions,
}: {
  chart: Chart;
  mode: Mode;
  actions?: EntryActions | undefined;
}) {
  const t = await getTranslations('clinical');
  const locale = await getLocale();
  const format = await getFormatter();
  const when = (iso: string) =>
    format.dateTime(new Date(iso), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: TIME_ZONE,
    });
  const day = (iso: string) =>
    format.dateTime(new Date(`${iso.slice(0, 10)}T00:00:00Z`), {
      dateStyle: 'medium',
      timeZone: 'UTC',
    });
  const corrections = new Map(
    chart.amendments.filter((a) => a.replacement_id).map((a) => [a.replacement_id!, a]),
  );
  const inError = new Map(
    chart.amendments.filter((a) => a.kind === 'entered_in_error').map((a) => [a.target_id, a]),
  );
  const corrected = (id: string) => {
    const a = corrections.get(id);
    const e = inError.get(id);
    return a || e ? (
      <p className="mt-1 text-sm text-amber-900">
        {a ? t('chart.correctedBecause', { reason: a.reason }) : null}
        {e ? t('chart.inErrorBecause', { reason: e.reason }) : null}
      </p>
    ) : null;
  };
  const allNotes = chart.encounters.flatMap((e) => e.notes);
  const targetText = (target: Chart['amendments'][number]['target']) => {
    if (!target) return null;
    if (target.body !== undefined) return target.body;
    const value =
      target.value_quantity !== null && target.value_quantity !== undefined
        ? `${String(target.value_quantity)} ${target.unit ?? ''}`
        : (target.value_result ?? null);
    return [codeText(target.code ?? null, locale), value].filter(Boolean).join(' : ');
  };
  const by = (name: string | null | undefined) =>
    name ? <span className="text-sm text-ink-600">{t('chart.by', { name })}</span> : null;

  return (
    <div className="space-y-6">
      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          title={mode === 'patient' ? t('chart.conditionsPlain') : t('chart.conditions')}
          icon="stethoscope"
          empty={chart.conditions.length === 0 ? t('chart.noneRecorded') : null}
        >
          <ul className="divide-y divide-slate-100">
            {chart.conditions.map((c) => (
              <li key={c.id} className="py-2">
                <p className="font-semibold text-ink-900">
                  {codeText(c.code, locale)}
                  {mode === 'clinician' && c.code ? (
                    <span className="ml-2 font-mono text-sm text-ink-600">{c.code.code}</span>
                  ) : null}
                </p>
                <p className="text-sm text-ink-700">
                  {t(`status.${statusKey(c.clinical_status)}`)}
                  {' · '}
                  {t(`status.${statusKey(c.verification_status)}`)}
                  {c.onset_date ? ` · ${t('chart.since', { date: day(c.onset_date) })}` : ''}
                </p>
                {c.note ? <p className="text-sm text-ink-700">{c.note}</p> : null}
                {by(c.recorded_by)}
                {corrected(c.id)}
                {actions ? actions('condition', c.id) : null}
              </li>
            ))}
          </ul>
        </Section>
        <Section
          title={mode === 'patient' ? t('chart.medicationsPlain') : t('chart.medications')}
          icon="clipboard"
          empty={chart.medications.length === 0 ? t('chart.noneRecorded') : null}
        >
          <ul className="divide-y divide-slate-100">
            {chart.medications.map((m) => (
              <li key={m.id} className="py-2">
                <p className="font-semibold text-ink-900">{codeText(m.code, locale)}</p>
                <p className="text-sm text-ink-700">
                  {[m.dosage_text, t(`status.${statusKey(m.status)}`)].filter(Boolean).join(' · ')}
                </p>
                {by(m.recorded_by)}
                {corrected(m.id)}
                {actions ? actions('medication', m.id) : null}
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <Section
        title={mode === 'patient' ? t('chart.observationsPlain') : t('chart.observations')}
        icon="heart"
        empty={chart.observations.length === 0 ? t('chart.noneRecorded') : null}
      >
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm">
            <caption className="sr-only">{t('chart.observations')}</caption>
            <thead className="text-ink-600">
              <tr>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  {t('chart.measure')}
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  {t('chart.value')}
                </th>
                <th scope="col" className="py-2 pr-4 font-semibold">
                  {t('chart.when')}
                </th>
                {actions ? (
                  <th scope="col" className="py-2 font-semibold">
                    <span className="sr-only">{t('chart.actions')}</span>
                  </th>
                ) : null}
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {chart.observations.map((o) => (
                <tr key={o.id}>
                  <td className="py-2 pr-4 font-medium text-ink-900">{codeText(o.code, locale)}</td>
                  <td className="py-2 pr-4 text-ink-900">
                    {o.value_quantity !== null
                      ? `${String(o.value_quantity)} ${o.unit ?? ''}`
                      : (o.value_result ?? '')}
                    {corrected(o.id)}
                    {by(o.recorded_by)}
                  </td>
                  <td className="py-2 pr-4 text-ink-700">{when(o.effective_time)}</td>
                  {actions ? <td className="py-2">{actions('observation', o.id)}</td> : null}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </Section>

      <div className="grid gap-6 lg:grid-cols-2">
        <Section
          title={t('chart.immunizations')}
          icon="shield"
          empty={chart.immunizations.length === 0 ? t('chart.noneRecorded') : null}
        >
          <ul className="divide-y divide-slate-100">
            {chart.immunizations.map((i) => (
              <li key={i.id} className="py-2">
                <p className="font-semibold text-ink-900">{codeText(i.code, locale)}</p>
                <p className="text-sm text-ink-700">
                  {[
                    i.occurrence_date ? day(i.occurrence_date) : null,
                    i.dose_number ? t('chart.dose', { n: i.dose_number }) : null,
                  ]
                    .filter(Boolean)
                    .join(' · ')}
                </p>
                {by(i.recorded_by)}
                {corrected(i.id)}
                {actions ? actions('immunization', i.id) : null}
              </li>
            ))}
          </ul>
        </Section>
        <Section
          title={t('chart.documents')}
          icon="file"
          empty={chart.documents.length === 0 ? t('chart.noDocuments') : null}
        >
          <ul className="divide-y divide-slate-100">
            {chart.documents.map((d) => (
              <li key={d.id} className="py-2">
                <p className="font-semibold text-ink-900">{d.title}</p>
                <p className="text-sm text-ink-700">
                  {codeText(d.code, locale)}
                  {' · '}
                  {when(d.recorded_at)}
                </p>
                {by(d.recorded_by)}
              </li>
            ))}
          </ul>
        </Section>
      </div>

      <Section
        title={t('chart.encounters')}
        icon="history"
        empty={chart.encounters.length === 0 ? t('chart.noEncounters') : null}
      >
        <ol className="space-y-4 border-l-2 border-brand-100 pl-4">
          {chart.encounters.map((e) => (
            <li key={e.id}>
              <p className="font-semibold text-ink-900">
                {when(e.started_at)}
                {' · '}
                {e.organization ?? ''}
              </p>
              <p className="text-sm text-ink-700">
                {[e.clinician, t(`status.${statusKey(e.status)}`)].filter(Boolean).join(' · ')}
              </p>
              <ul className="mt-2 space-y-2">
                {noteVersions(e.notes, allNotes).map(({ note, history }) => (
                  <li key={note.id} className="rounded-lg bg-surface-muted px-3 py-2">
                    <p className="flex flex-wrap items-center gap-2 text-sm text-ink-600">
                      {note.status === 'draft' ? (
                        <Badge tone="warning">{t('notes.draft')}</Badge>
                      ) : (
                        <Badge tone="brand">
                          {t('notes.signedOn', {
                            date: note.signed_at ? when(note.signed_at) : '',
                          })}
                        </Badge>
                      )}
                      {note.amends_id ? <Badge tone="warning">{t('notes.amended')}</Badge> : null}
                      {note.entered_in_error ? (
                        <Badge tone="danger">{t('notes.inError')}</Badge>
                      ) : null}
                      {note.author ? <span>{note.author}</span> : null}
                    </p>
                    <p
                      className={`mt-1 whitespace-pre-wrap text-ink-900 ${note.entered_in_error ? 'line-through' : ''}`}
                    >
                      {note.body}
                    </p>
                    {corrected(note.id)}
                    {history.length > 0 ? (
                      <details className="mt-2">
                        <summary className="cursor-pointer text-sm font-medium text-brand-700">
                          {t('notes.history', { count: history.length })}
                        </summary>
                        <ol className="mt-2 space-y-2">
                          {history.map((h) => (
                            <li
                              key={h.id}
                              className="border-l-2 border-amber-300 pl-3 text-sm text-ink-700"
                            >
                              <p>
                                {h.signed_at ? when(h.signed_at) : ''} {h.author ?? ''}
                              </p>
                              <p className="whitespace-pre-wrap">{h.body}</p>
                            </li>
                          ))}
                        </ol>
                      </details>
                    ) : null}
                    {actions ? actions('note', note.id) : null}
                  </li>
                ))}
              </ul>
            </li>
          ))}
        </ol>
      </Section>

      <Section
        title={t('chart.amendments')}
        icon="history"
        empty={chart.amendments.length === 0 ? t('chart.noAmendments') : null}
      >
        <ul className="divide-y divide-slate-100" data-testid="amendments">
          {chart.amendments.map((a) => (
            <li key={a.id} className="py-2 text-sm">
              <p className="font-semibold text-ink-900">
                {t(`amendment.${a.kind}`)}
                {' · '}
                {t(`entity.${a.entity_table as 'note'}`)}
              </p>
              {targetText(a.target) ? (
                <p className="mt-1 line-clamp-3 rounded bg-surface-muted px-2 py-1 whitespace-pre-wrap text-ink-700">
                  {t('chart.was', { text: targetText(a.target) ?? '' })}
                </p>
              ) : null}
              <p className="text-ink-800">{t('chart.reason', { reason: a.reason })}</p>
              <p className="text-ink-600">
                {when(a.at)}
                {a.author ? ` · ${a.author}` : ''}
              </p>
            </li>
          ))}
        </ul>
      </Section>
    </div>
  );
}
