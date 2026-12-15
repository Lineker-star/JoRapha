import { getTranslations } from 'next-intl/server';

import { buttonClass } from '@/components/ui/Button';

const control =
  'mt-1 block min-h-12 w-full rounded-lg border border-slate-300 bg-white px-3 text-base focus:border-brand-600 focus:ring-2 focus:ring-brand-100 focus:outline-none';

/**
 * The period and facility of a report, in the page address: months and a facility id only, never anything about a
 * person. The database decides what each person may see (api.activity_report).
 */
export async function ReportFilters({
  facilities,
  selected,
  from,
  to,
  allowAll,
}: {
  facilities: { id: string; name: string }[];
  selected: string | null;
  from: string;
  to: string;
  allowAll: boolean;
}) {
  const t = await getTranslations('reports.filters');
  return (
    <form
      method="get"
      className="grid gap-4 rounded-2xl border border-slate-200/80 bg-white p-4 shadow-card sm:grid-cols-2 lg:grid-cols-4"
    >
      {allowAll || facilities.length > 1 ? (
        <label className="block sm:col-span-2 lg:col-span-1">
          <span className="text-sm font-medium text-ink-900">{t('facility')}</span>
          <select name="org" defaultValue={selected ?? ''} className={control}>
            {allowAll ? <option value="">{t('all')}</option> : null}
            {facilities.map((f) => (
              <option key={f.id} value={f.id}>
                {f.name}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      <label className="block">
        <span className="text-sm font-medium text-ink-900">{t('from')}</span>
        <input type="month" name="from" defaultValue={from} className={control} />
      </label>
      <label className="block">
        <span className="text-sm font-medium text-ink-900">{t('to')}</span>
        <input type="month" name="to" defaultValue={to} className={control} />
      </label>
      <div className="flex items-end">
        <button type="submit" className={`${buttonClass('primary')} w-full`}>
          {t('apply')}
        </button>
      </div>
      <p className="text-xs text-ink-600 sm:col-span-2 lg:col-span-4">{t('hint')}</p>
    </form>
  );
}
