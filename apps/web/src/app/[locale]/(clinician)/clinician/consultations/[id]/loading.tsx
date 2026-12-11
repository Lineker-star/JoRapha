import { useTranslations } from 'next-intl';

/** Shown while the audited chart is read. */
export default function ConsultationLoading() {
  const t = useTranslations('clinical');
  return (
    <div className="mx-auto max-w-6xl space-y-4 px-4 py-8" role="status" aria-live="polite">
      <p className="font-medium text-ink-700">{t('consultation.loading')}</p>
      <div className="h-16 animate-pulse rounded-2xl bg-slate-200" />
      <div className="h-24 animate-pulse rounded-2xl bg-red-100" />
      <div className="h-64 animate-pulse rounded-2xl bg-slate-100" />
    </div>
  );
}
