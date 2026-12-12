import { getTranslations } from 'next-intl/server';

/** Grey shapes shown at once while a page loads, so that a tap always answers immediately. */
export async function PageSkeleton() {
  const t = await getTranslations('app');
  return (
    <div
      role="status"
      aria-label={t('loading')}
      className="mx-auto max-w-6xl animate-pulse px-4 py-6"
    >
      <div className="h-8 w-2/3 max-w-xs rounded-lg bg-slate-200" />
      <div className="mt-3 h-4 w-full max-w-md rounded bg-slate-200/70" />
      <div className="mt-8 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-32 rounded-2xl bg-white shadow-card ring-1 ring-slate-200/60" />
        ))}
      </div>
    </div>
  );
}
