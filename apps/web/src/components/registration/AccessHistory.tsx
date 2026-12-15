import { getFormatter, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { createSupabaseServerClient } from '@/lib/supabase/server';

const historySchema = z.array(
  z.object({
    occurred_at: z.string(),
    action: z.string(),
    actor_role: z.string().nullable(),
    actor_name: z.string().nullable(),
    by_me: z.boolean(),
    purpose: z.string().nullable(),
  }),
);

/**
 * Who used a record (playbook Step 1.3): the caller's own, or one they are an effective caregiver of. The database
 * decides (api.my_access_history); a person appears by name only when the patient already knows them.
 */
export async function AccessHistory({ patientId }: { patientId?: string }) {
  const t = await getTranslations('history');
  const format = await getFormatter();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema('api')
    .rpc('my_access_history', { ...(patientId ? { p_patient_id: patientId } : {}), p_limit: 20 });
  if (error) throw new Error('could not read the access history');
  const rows = historySchema.parse(data);
  const label = (group: 'actions' | 'roles' | 'purposes', code: string | null) => {
    if (!code) return null;
    const key = `${group}.${code}` as 'actions.read';
    return t.has(key) ? t(key) : null;
  };

  return (
    <section
      className="space-y-4 rounded-2xl border border-slate-200/80 bg-white shadow-card p-5"
      data-testid="access-history"
    >
      <h2 className="text-xl font-semibold">{t('title')}</h2>
      <p className="text-ink-600">{t('intro')}</p>
      {rows.length === 0 ? <p>{t('none')}</p> : null}
      <ul className="divide-y divide-slate-200">
        {rows.map((r, i) => {
          const who = r.by_me
            ? t('you')
            : (r.actor_name ?? label('roles', r.actor_role) ?? t('someone'));
          // An audit review reads the list of who used the record, not the health record itself.
          const what =
            r.purpose === 'audit_review'
              ? t('actions.audit_review')
              : (label('actions', r.action) ?? t('actions.other'));
          const why = label('purposes', r.purpose);
          return (
            <li key={`${r.occurred_at}-${i}`} className="py-3">
              <p className="font-medium">{t('item', { who, what })}</p>
              <p className="text-sm text-ink-600">
                {why
                  ? t('when', {
                      date: format.dateTime(new Date(r.occurred_at), {
                        dateStyle: 'medium',
                        timeStyle: 'short',
                      }),
                      why,
                    })
                  : format.dateTime(new Date(r.occurred_at), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    })}
              </p>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
