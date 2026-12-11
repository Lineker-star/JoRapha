import { getFormatter, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { BreakGlassReviewForm } from '@/components/breakglass/ReviewForm';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import { createSupabaseServerClient } from '@/lib/supabase/server';

const queueSchema = z.array(
  z.object({
    care_relationship_id: z.string(),
    started_at: z.string(),
    reason: z.string().nullable(),
    clinician: z.string(),
    facility: z.string(),
    patient_jorapha_id: z.string().nullable(),
  }),
);

/** Platform administrators (MFA) review every break-glass use (playbook Step 1.3, migration 0026). */
export default async function BreakGlassReviewPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const { roles } = await requireArea('admin', locale);
  if (!roles.includes('platform_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('breakGlass');
  const format = await getFormatter();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('break_glass_queue');
  if (error) throw new Error('could not read the break-glass queue');
  const queue = queueSchema.parse(data);

  return (
    <div className="mx-auto max-w-3xl space-y-6 px-4 py-10">
      <div className="space-y-2">
        <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">{t('title')}</h1>
        <p className="text-ink-600">{t('intro')}</p>
      </div>
      {queue.length === 0 ? <p>{t('none')}</p> : null}
      {queue.map((q) => (
        <article
          key={q.care_relationship_id}
          className="space-y-3 rounded-2xl border border-slate-200/80 bg-white shadow-card p-5"
        >
          <p className="font-medium">
            {t('item', {
              clinician: q.clinician,
              facility: q.facility,
              jorapha: q.patient_jorapha_id ?? '',
              date: format.dateTime(new Date(q.started_at), {
                dateStyle: 'medium',
                timeStyle: 'short',
              }),
            })}
          </p>
          <p className="text-ink-600">{t('reason', { reason: q.reason ?? '' })}</p>
          <BreakGlassReviewForm id={q.care_relationship_id} />
        </article>
      ))}
    </div>
  );
}
