import { getTranslations } from 'next-intl/server';

import { correctResults, enterResults } from '@/lib/lab/actions';
import { FLAGS, type LabResult } from '@/lib/lab/rules';

import { LabForm } from './LabForm';

const ROWS = 6;

/**
 * Structured results for one request: up to 6 rows of code, label, value, unit, reference range and flag. The rows
 * start with the current results, so changing one keeps its code and replaces it instead of adding a second row.
 * `correct`: the result was released; the change needs a reason and a new release (0053).
 */
export async function ResultEntry({
  requestId,
  current = [],
  correct = false,
}: {
  requestId: string;
  current?: readonly LabResult[] | null;
  correct?: boolean;
}) {
  const t = await getTranslations('lab');
  const input =
    'min-h-12 w-full rounded-xl border border-slate-300 px-2 focus-visible:ring-2 focus-visible:ring-brand-700';
  const rows = Array.from({ length: Math.max(ROWS, current?.length ?? 0) }, (_, i) => current?.[i]);
  return (
    <details className="w-full rounded-xl border border-slate-200 p-3">
      <summary className="min-h-12 cursor-pointer font-semibold text-brand-700">
        {correct ? t('correct.open') : t('entry.open')}
      </summary>
      <LabForm
        action={correct ? correctResults : enterResults}
        hidden={{
          requestId,
          // To send only what changed (actions.ts).
          current: JSON.stringify(
            (current ?? []).map(({ code, label, value, unit, reference_range, flag }) => ({
              code,
              label,
              value,
              unit,
              reference_range,
              flag,
            })),
          ),
        }}
        tone={correct ? 'danger' : 'primary'}
        submitLabel={correct ? t('correct.save') : t('entry.save')}
        doneMessage={correct ? t('correct.saved') : t('entry.saved')}
        className="mt-3 space-y-3"
      >
        <p className="text-sm text-ink-600">{correct ? t('correct.help') : t('entry.help')}</p>
        {correct ? (
          <label className="block text-sm font-semibold text-ink-900">
            {t('correct.reason')}
            <input name="reason" required minLength={5} maxLength={300} className={input} />
          </label>
        ) : null}
        {rows.map((row, i) => (
          <fieldset key={i} className="grid gap-2 sm:grid-cols-6">
            <legend className="sr-only">{t('entry.row', { n: i + 1 })}</legend>
            {(
              [
                ['code', row?.code],
                ['label', row?.label],
                ['value', row?.value],
                ['unit', row?.unit],
                ['range', row?.reference_range],
              ] as const
            ).map(([f, value]) => (
              <label key={f} className="text-xs text-ink-700">
                {t(`entry.${f}`)}
                <input
                  name={`${f}${String(i)}`}
                  defaultValue={value ?? ''}
                  // A current row keeps its code, so that it is replaced rather than added again.
                  readOnly={f === 'code' && row !== undefined}
                  className={input}
                  maxLength={f === 'value' ? 200 : 150}
                />
              </label>
            ))}
            <label className="text-xs text-ink-700">
              {t('entry.flag')}
              <select name={`flag${String(i)}`} className={input} defaultValue={row?.flag ?? ''}>
                <option value="">{t('entry.noFlag')}</option>
                {FLAGS.map((fl) => (
                  <option key={fl} value={fl}>
                    {t(`flag.${fl}`)}
                  </option>
                ))}
              </select>
            </label>
          </fieldset>
        ))}
      </LabForm>
    </details>
  );
}
