import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import type { ReactNode } from 'react';

import { Badge, Card } from '@/components/ui/Card';
import { flagTone, type LabRequest, statusTone } from '@/lib/lab/rules';
import { TIME_ZONE } from '@/lib/scheduling/rules';

/**
 * One lab request: test, laboratory, status and — only when the database returned them — the current results. The
 * card never infers results: "results" is null until they are visible to this viewer.
 */
export async function LabRequestCard({
  request,
  view,
  children,
}: {
  request: LabRequest;
  view: 'lab' | 'clinician' | 'patient';
  children?: ReactNode;
}) {
  const t = await getTranslations('lab');
  const locale = (await getLocale()) === 'en' ? 'en' : 'fr';
  const format = await getFormatter();
  const when = (iso: string) =>
    format.dateTime(new Date(iso), {
      dateStyle: 'medium',
      timeStyle: 'short',
      timeZone: TIME_ZONE,
    });
  const name = locale === 'fr' ? request.test.name_fr : request.test.name_en;
  return (
    <Card
      as="article"
      className={`space-y-3 ${request.priority === 'urgent' ? 'border-2 border-amber-300' : ''}`}
    >
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div>
          <h3 className="text-lg font-bold text-ink-900">{name}</h3>
          <p className="text-sm text-ink-600">
            {request.lab ?? ''}
            {' · '}
            {t('card.ordered', { time: when(request.created_at) })}
            {request.label_code && view !== 'patient'
              ? ` · ${t('card.label', { code: request.label_code })}`
              : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {request.priority === 'urgent' ? <Badge tone="warning">{t('card.urgent')}</Badge> : null}
          <Badge tone={statusTone(request.status)}>{t(`status.${request.status}`)}</Badge>
        </div>
      </div>
      {request.clinical_note && view !== 'patient' ? (
        <p className="text-sm text-ink-700">{t('card.note', { note: request.clinical_note })}</p>
      ) : null}
      {request.rejection_reason ? (
        <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-900">
          {t('card.rejected', { reason: request.rejection_reason })}
        </p>
      ) : null}
      {request.results === null ? (
        view === 'lab' ? null : (
          <p className="text-sm text-ink-600">
            {request.waiting_review ? t('card.waitingReview') : t('card.notYet')}
          </p>
        )
      ) : request.results.length ? (
        <table className="w-full text-sm">
          <caption className="sr-only">{t('card.results', { test: name })}</caption>
          <thead>
            <tr className="text-left text-ink-600">
              <th scope="col" className="py-1">
                {t('card.what')}
              </th>
              <th scope="col" className="py-1">
                {t('card.value')}
              </th>
              <th scope="col" className="py-1">
                {t('card.range')}
              </th>
            </tr>
          </thead>
          <tbody>
            {request.results.map((r) => (
              <tr key={r.code} className="border-t border-slate-200">
                <td className="py-1">{r.label}</td>
                <td className="py-1 font-semibold">
                  {r.value}
                  {r.unit ? ` ${r.unit}` : ''}
                  {r.flag && r.flag !== 'normal' ? (
                    <span className="ml-2">
                      <Badge tone={flagTone(r.flag)}>{t(`flag.${r.flag}`)}</Badge>
                    </span>
                  ) : null}
                  {r.corrected ? (
                    <span className="ml-2 text-xs text-ink-600">{t('card.corrected')}</span>
                  ) : null}
                </td>
                <td className="py-1 text-ink-600">{r.reference_range ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : null}
      {request.released_at && request.results !== null ? (
        <p className="text-xs text-ink-600">
          {t('card.released', { time: when(request.released_at) })}
        </p>
      ) : null}
      {request.corrected_at ? (
        <p className="rounded-xl bg-amber-50 p-3 text-sm text-amber-900">
          {request.results === null
            ? t('card.correcting', { time: when(request.corrected_at) })
            : t('card.correctedOn', { time: when(request.corrected_at) })}
          {request.correction_reason && view !== 'patient'
            ? ` ${t('card.correctionReason', { reason: request.correction_reason })}`
            : null}
        </p>
      ) : null}
      {request.review_note && request.results !== null ? (
        <p className="rounded-xl bg-slate-100 p-3 text-sm text-ink-800">
          {t('card.reviewNote', { note: request.review_note })}
        </p>
      ) : null}
      {children ? <div className="flex flex-wrap gap-3">{children}</div> : null}
    </Card>
  );
}
