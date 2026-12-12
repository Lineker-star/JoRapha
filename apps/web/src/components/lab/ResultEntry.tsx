import { getTranslations } from 'next-intl/server';

import { enterResults } from '@/lib/lab/actions';
import { FLAGS } from '@/lib/lab/rules';

import { LabForm } from './LabForm';

/** Structured results for one request: up to 6 rows of code, label, value, unit, reference range and flag. */
export async function ResultEntry({ requestId }: { requestId: string }) {
  const t = await getTranslations('lab');
  const input =
    'min-h-12 w-full rounded-xl border border-slate-300 px-2 focus-visible:ring-2 focus-visible:ring-brand-700';
  return (
    <details className="w-full rounded-xl border border-slate-200 p-3">
      <summary className="min-h-12 cursor-pointer font-semibold text-brand-700">
        {t('entry.open')}
      </summary>
      <LabForm
        action={enterResults}
        hidden={{ requestId }}
        submitLabel={t('entry.save')}
        doneMessage={t('entry.saved')}
        className="mt-3 space-y-3"
      >
        <p className="text-sm text-ink-600">{t('entry.help')}</p>
        {[0, 1, 2, 3, 4, 5].map((i) => (
          <fieldset key={i} className="grid gap-2 sm:grid-cols-6">
            <legend className="sr-only">{t('entry.row', { n: i + 1 })}</legend>
            {(['code', 'label', 'value', 'unit', 'range'] as const).map((f) => (
              <label key={f} className="text-xs text-ink-700">
                {t(`entry.${f}`)}
                <input
                  name={`${f}${String(i)}`}
                  className={input}
                  maxLength={f === 'value' ? 200 : 150}
                />
              </label>
            ))}
            <label className="text-xs text-ink-700">
              {t('entry.flag')}
              <select name={`flag${String(i)}`} className={input} defaultValue="">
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
