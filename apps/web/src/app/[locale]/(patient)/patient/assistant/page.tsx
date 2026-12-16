import { getFormatter, getLocale, getTranslations } from 'next-intl/server';

import {
  AssistantForm,
  type PersonChoice,
  type PrescriptionChoice,
} from '@/components/assistant/AssistantForm';
import { SafetyBanner } from '@/components/teleconsult/SafetyBanner';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { ASSISTANT_TASKS, statusSchema } from '@/lib/assistant/rules';
import { getAuthState } from '@/lib/auth/session';
import { loadPatientPrescriptions } from '@/lib/orders/load';
import { asRoute } from '@/lib/orders/rules';
import { myPatientChoices } from '@/lib/scheduling/load';
import { TIME_ZONE } from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

/** AI assistant (Step 6.1, PRD-ID-013): information only. Off until clinical governance approves it. */
export default async function AssistantPage({
  params,
  searchParams,
}: LocaleParams & { searchParams: Promise<{ task?: string | string[] }> }) {
  await resolveLocaleParam(params);
  const t = await getTranslations('assistant');
  const clinical = await getTranslations('clinical');
  const locale = await getLocale();
  const format = await getFormatter();
  const supabase = await createSupabaseServerClient();
  const answer = await supabase.schema('api').rpc('assistant_status');
  const parsed = statusSchema.safeParse(answer.data);
  const status = parsed.success ? parsed.data : { available: false, explain_document: false };
  const emergency = <SafetyBanner organization={null} phone={null} />;
  const tasks = ASSISTANT_TASKS.filter((k) => k !== 'explain_document' || status.explain_document);
  const asked = (await searchParams).task;
  const task = tasks.find((k) => k === asked) ?? 'navigate';

  const prescriptions: PrescriptionChoice[] = [];
  const people: PersonChoice[] = [];
  if (status.available && (task === 'explain_document' || task === 'prepare_visit')) {
    const { userId } = await getAuthState();
    for (const choice of await myPatientChoices(userId ?? '')) {
      const name = choice.isSelf ? t('myself') : (choice.name ?? '');
      people.push({ id: choice.patientId, name });
      if (task === 'prepare_visit') continue;
      const list = await loadPatientPrescriptions(choice.patientId);
      if (!list.ok) continue;
      for (const p of list.value.filter((x) => x.valid))
        prescriptions.push({
          id: p.id,
          medicine: `${(locale === 'en' ? p.code?.display_en : p.code?.display_fr) ?? ''} · ${name}`,
          original: [
            p.dose,
            clinical(`orders.route.${asRoute(p.route)}`),
            p.frequency,
            t('days', { count: p.duration_days }),
            p.instructions ?? '',
            t('writtenBy', {
              name: p.prescriber ?? '',
              date: format.dateTime(new Date(p.created_at), {
                dateStyle: 'medium',
                timeZone: TIME_ZONE,
              }),
            }),
          ]
            .filter(Boolean)
            .join('\n'),
        });
    }
  }

  return (
    <>
      <PageHeader title={t('title')} intro={t('intro')} icon="message" />
      <div className="mx-auto max-w-3xl space-y-6 px-4 py-8">
        {emergency}
        {!status.available ? (
          <EmptyState icon="clock" title={t('unavailable')} />
        ) : (
          <>
            <p className="rounded-xl bg-brand-50 p-4 text-sm text-brand-900">{t('notice')}</p>
            <nav aria-label={t('tasks')} className="flex flex-wrap gap-2">
              {tasks.map((k) => (
                <Link
                  key={k}
                  href={{ pathname: '/patient/assistant', query: { task: k } }}
                  aria-current={k === task ? 'page' : undefined}
                  className={`inline-flex min-h-12 items-center rounded-xl border px-4 font-medium ${
                    k === task
                      ? 'border-brand-400 bg-brand-400 text-brand-950'
                      : 'border-slate-300 bg-white text-ink-900'
                  }`}
                >
                  {t(`task.${k}`)}
                </Link>
              ))}
            </nav>
            {task === 'explain_document' && prescriptions.length === 0 ? (
              <EmptyState icon="file" title={t('noDocument')} />
            ) : (
              <AssistantForm
                key={task}
                task={task}
                prescriptions={prescriptions}
                people={people}
                emergency={emergency}
              />
            )}
          </>
        )}
      </div>
    </>
  );
}
