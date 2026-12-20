import { getTranslations } from 'next-intl/server';

import { LabForm } from '@/components/lab/LabForm';
import { LabRequestCard } from '@/components/lab/LabRequestCard';
import { ResultEntry } from '@/components/lab/ResultEntry';
import { PatientIdentity } from '@/components/orders/PatientIdentity';
import { buttonClass } from '@/components/ui/Button';
import { EmptyState, PageHeader } from '@/components/ui/Card';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { labStep, releaseResult } from '@/lib/lab/actions';
import { loadMyLaboratories, loadWorklist } from '@/lib/lab/load';
import { canCorrect, canEnterResults, labSteps } from '@/lib/lab/rules';

/**
 * The laboratory's worklist (Step 5.1): urgent first, then oldest. Works on a cheap laptop browser and is the manual
 * fallback for a laboratory without its own system. Results are released only by a validator who did not enter them.
 */
export default async function LabWorklistPage({
  params,
  searchParams,
}: LocaleParams & { searchParams: Promise<{ lab?: string; all?: string }> }) {
  await resolveLocaleParam(params);
  const t = await getTranslations('lab');
  const query = await searchParams;
  const labs = await loadMyLaboratories();
  const staffLabs = labs.ok ? labs.value.filter((l) => l.is_staff || l.is_admin) : [];
  const lab = staffLabs.find((l) => l.id === query.lab) ?? staffLabs[0] ?? null;
  const all = query.all === '1';
  const worklist = lab && lab.is_staff ? await loadWorklist(lab.id, all ? 'all' : 'open') : null;

  return (
    <>
      <PageHeader
        title={t('worklist.title')}
        intro={t('worklist.intro')}
        icon="clipboard"
        actions={
          lab ? (
            <>
              <Link
                href={`/facility/lab?lab=${lab.id}${all ? '' : '&all=1'}`}
                className={buttonClass('secondary')}
              >
                {t(all ? 'worklist.onlyOpen' : 'worklist.showAll')}
              </Link>
              {lab.is_admin ? (
                <Link
                  href={`/facility/lab/settings?lab=${lab.id}`}
                  className={buttonClass('secondary')}
                >
                  {t('settings.title')}
                </Link>
              ) : null}
            </>
          ) : null
        }
      />
      <div className="mx-auto max-w-5xl space-y-4 px-4 py-8">
        {staffLabs.length > 1 ? (
          <nav aria-label={t('worklist.choose')} className="flex flex-wrap gap-2">
            {staffLabs.map((l) => (
              <Link
                key={l.id}
                href={`/facility/lab?lab=${l.id}`}
                aria-current={l.id === lab?.id ? 'page' : undefined}
                className={buttonClass(l.id === lab?.id ? 'primary' : 'secondary')}
              >
                {l.name}
              </Link>
            ))}
          </nav>
        ) : null}
        {!lab ? (
          <EmptyState icon="lock" title={t('worklist.noLab')} text={t('worklist.noLabText')} />
        ) : !worklist ? (
          <EmptyState
            icon="settings"
            title={t('worklist.adminOnly')}
            text={t('worklist.adminOnlyText')}
          />
        ) : !worklist.ok ? (
          <EmptyState icon="lock" title={t(`load.${worklist.reason}`)} text={t('load.text')} />
        ) : worklist.value.length === 0 ? (
          <EmptyState icon="check" title={t('worklist.empty')} text={t('worklist.emptyText')} />
        ) : (
          <ul className="space-y-4">
            {worklist.value.map((r) => (
              <li key={r.id}>
                <LabRequestCard request={r} view="lab">
                  {r.patient ? <PatientIdentity person={r.patient} className="w-full" /> : null}
                  <Link href={`/lab-label/${r.id}`} className={buttonClass('secondary')}>
                    {t('worklist.printLabel')}
                  </Link>
                  {labSteps(r.status)
                    .filter((s) => s !== 'rejected')
                    .map((step) => (
                      <LabForm
                        key={step}
                        action={labStep}
                        hidden={{ requestId: r.id, step }}
                        submitLabel={t(`step.${step}`)}
                      />
                    ))}
                  {labSteps(r.status).includes('rejected') ? (
                    <LabForm
                      action={labStep}
                      tone="danger"
                      hidden={{ requestId: r.id, step: 'rejected' }}
                      submitLabel={t('step.rejected')}
                    >
                      <label
                        className="block text-sm font-semibold text-ink-900"
                        htmlFor={`reason-${r.id}`}
                      >
                        {t('step.reason')}
                      </label>
                      <input
                        id={`reason-${r.id}`}
                        name="reason"
                        required
                        maxLength={300}
                        className="min-h-12 w-full rounded-xl border border-slate-300 px-3 focus-visible:ring-2 focus-visible:ring-brand-700"
                      />
                    </LabForm>
                  ) : null}
                  {canEnterResults(r.status) ? (
                    <ResultEntry requestId={r.id} current={r.results} />
                  ) : null}
                  {canCorrect(r.status) ? (
                    <ResultEntry requestId={r.id} current={r.results} correct />
                  ) : null}
                  {r.status === 'resulted' && r.can_release ? (
                    <LabForm
                      action={releaseResult}
                      hidden={{ requestId: r.id }}
                      submitLabel={t('release.action')}
                      doneMessage={t('release.done')}
                    >
                      <p className="text-sm text-ink-700">{t('release.help')}</p>
                    </LabForm>
                  ) : null}
                </LabRequestCard>
              </li>
            ))}
          </ul>
        )}
      </div>
    </>
  );
}
