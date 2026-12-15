import { getFormatter, getTranslations } from 'next-intl/server';

import { Icon } from '@/components/ui/Icon';
import { barWidth, type ActivityReport as Report, type Cell, cellOf } from '@/lib/reports/activity';
import { TIME_ZONE } from '@/lib/scheduling/rules';

/**
 * Counts by month (PRD-ID-014, BO-07). Counts from 1 to 4 arrive as null and are shown as "fewer than 5", never as
 * zero, also in the bars; a total with a hidden month is only "at least". The month counted so far is marked, and the
 * source and the time of counting are always shown (RULE-08).
 */
export async function ActivityReport({ report }: { report: Report }) {
  const t = await getTranslations('reports');
  const format = await getFormatter();
  const monthName = (m: string) =>
    format.dateTime(new Date(`${m}-15T12:00:00Z`), {
      month: 'short',
      year: 'numeric',
      timeZone: TIME_ZONE,
    });
  const month = (m: string) =>
    m === report.partial_month ? t('toDate', { month: monthName(m) }) : monthName(m);
  const show = (c: Cell) =>
    c.kind === 'hidden'
      ? t('hidden', { n: report.threshold })
      : c.kind === 'atLeast'
        ? t('atLeast', { n: format.number(c.value) })
        : format.number(c.value);

  return (
    <div className="space-y-4">
      <p className="text-sm text-ink-700">
        {[
          t('period', { from: monthName(report.from), to: monthName(report.to) }),
          report.partial_month ? t('partial') : null,
        ]
          .filter(Boolean)
          .join(' ')}
      </p>
      <p className="text-xs text-ink-600">
        {t('source', {
          date: format.dateTime(new Date(report.generated_at), {
            dateStyle: 'medium',
            timeStyle: 'short',
            timeZone: TIME_ZONE,
          }),
        })}
      </p>
      <p className="flex gap-2 rounded-xl bg-brand-50 px-3 py-2 text-sm text-brand-900">
        <Icon name="lock" className="mt-0.5 h-4 w-4 shrink-0" />
        <span>{t('suppression', { n: report.threshold })}</span>
      </p>

      {/* Phones: one card per line, with a bar for each month. */}
      <ul className="space-y-3 lg:hidden">
        {report.lines.map((l) => (
          <li
            key={l.key}
            className="rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card"
          >
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="font-semibold text-ink-900">{t(`lines.${l.key}.title`)}</h3>
                <p className="text-xs text-ink-600">{t(`lines.${l.key}.hint`)}</p>
              </div>
              <p className="shrink-0 text-right whitespace-nowrap">
                <span className="block text-2xl leading-none font-bold text-ink-900 tabular-nums">
                  {show(cellOf(l.total, l.at_least))}
                </span>
                <span className="text-xs text-ink-600">{t('total')}</span>
              </p>
            </div>
            <ul className="mt-3 space-y-1.5">
              {report.months.map((m, i) => (
                <li key={m} className="grid grid-cols-[6.5rem_1fr_4rem] items-center gap-2 text-sm">
                  <span className="text-ink-600">{month(m)}</span>
                  <span
                    className="h-2 overflow-hidden rounded-full bg-slate-100"
                    aria-hidden="true"
                  >
                    {l.counts[i] === null ? (
                      // Hidden: striped, never the empty bar of a real zero.
                      <span className="block h-full w-full bg-[repeating-linear-gradient(135deg,var(--color-slate-400)_0_3px,transparent_3px_6px)]" />
                    ) : (
                      <span
                        className="block h-full rounded-full bg-brand-500"
                        style={{ width: `${barWidth(l.counts, i)}%` }}
                      />
                    )}
                  </span>
                  <span className="text-right text-ink-900 tabular-nums">
                    {show(cellOf(l.counts[i] ?? null))}
                  </span>
                </li>
              ))}
            </ul>
          </li>
        ))}
      </ul>

      {/* Larger screens: one table. */}
      <div className="hidden overflow-x-auto rounded-2xl border border-slate-200/80 bg-white shadow-card lg:block">
        <table className="w-full text-sm">
          <caption className="sr-only">{t('caption')}</caption>
          <thead className="bg-slate-50 text-left text-ink-700">
            <tr>
              <th scope="col" className="px-4 py-3 font-semibold">
                {t('line')}
              </th>
              {report.months.map((m) => (
                <th
                  key={m}
                  scope="col"
                  className="px-3 py-3 text-right font-semibold whitespace-nowrap"
                >
                  {month(m)}
                </th>
              ))}
              <th scope="col" className="px-4 py-3 text-right font-semibold">
                {t('total')}
              </th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-200">
            {report.lines.map((l) => (
              <tr key={l.key}>
                <th scope="row" className="px-4 py-3 text-left font-normal">
                  <span className="block font-medium text-ink-900">
                    {t(`lines.${l.key}.title`)}
                  </span>
                  <span className="block text-xs text-ink-600">{t(`lines.${l.key}.hint`)}</span>
                </th>
                {report.months.map((m, i) => (
                  <td key={m} className="px-3 py-3 text-right text-ink-900 tabular-nums">
                    {show(cellOf(l.counts[i] ?? null))}
                  </td>
                ))}
                <td className="px-4 py-3 text-right font-semibold text-ink-900 tabular-nums">
                  {show(cellOf(l.total, l.at_least))}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="text-xs text-ink-600">{t('recorded')}</p>
    </div>
  );
}
