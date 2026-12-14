import { getFormatter, getTranslations } from 'next-intl/server';

import { AllergyPanel, ChartView } from '@/components/clinical/ChartView';
import {
  AmendNoteForm,
  EntryForm,
  FinishForm,
  IdentityForm,
  InErrorForm,
  NoteEditor,
} from '@/components/clinical/DocumentForms';
import { PatientBanner } from '@/components/clinical/PatientBanner';
import { ConsultationFollowUp } from '@/components/follow-up/ConsultationFollowUp';
import { ConsultationLab } from '@/components/lab/ConsultationLab';
import { PatientReferralList, PrescriptionList } from '@/components/orders/OrderLists';
import { PrescribeForm, ReferralForm } from '@/components/orders/OrderForms';
import { buttonClass } from '@/components/ui/Button';
import { Card, EmptyState } from '@/components/ui/Card';
import { Icon } from '@/components/ui/Icon';
import { Link } from '@/i18n/navigation';
import { resolveLocaleParam } from '@/i18n/params';
import { loadChart, loadCodeLists, loadEncounterContext } from '@/lib/clinical/load';
import { ENTRY_KINDS, type EntryKind } from '@/lib/clinical/rules';
import {
  loadDestinations,
  loadPatientPrescriptions,
  loadPatientReferrals,
} from '@/lib/orders/load';
import { TIME_ZONE } from '@/lib/scheduling/rules';

import { RemotePanel } from './RemotePanel';

function NotAvailable({ title, text }: { title: string; text: string }) {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10">
      <EmptyState icon="lock" title={title} text={text} />
    </div>
  );
}

/**
 * The clinician's consultation screen (Steps 3.3 and 3.5): patient banner and allergies always on top, the identity
 * check before anything can be recorded, then the longitudinal chart beside the documentation tools. Every read is
 * one audited api.patient_chart call; the database decides every write (migration 0029).
 */
export default async function ConsultationPage({
  params,
}: {
  params: Promise<{ locale: string; id: string }>;
}) {
  const { id } = await params;
  const locale = await resolveLocaleParam(params);
  const t = await getTranslations('clinical');
  const format = await getFormatter();

  const context = await loadEncounterContext(id);
  if (!context.ok && context.reason === 'mfa') {
    return (
      <div className="mx-auto max-w-3xl px-4 py-10">
        <EmptyState
          icon="lock"
          title={t('consultation.mfaTitle')}
          text={t('consultation.needMfa')}
        />
        <p className="mt-4 text-center">
          <Link
            href={`/mfa?next=${encodeURIComponent(`/${locale}/clinician/consultations/${id}`)}`}
            className={buttonClass('primary')}
          >
            {t('consultation.mfaAction')}
          </Link>
        </p>
      </div>
    );
  }
  if (!context.ok) {
    return (
      <NotAvailable title={t('consultation.notAllowed')} text={t('consultation.notAllowedText')} />
    );
  }
  const ctx = context.value;
  const chartResult = await loadChart(ctx.patient_id, 'care');
  if (!chartResult.ok) {
    return (
      <NotAvailable title={t('consultation.notAllowed')} text={t('consultation.notAllowedText')} />
    );
  }
  const chart = chartResult.value;
  const identified = ctx.identity_method !== null;
  const canDocument = ctx.open && identified && ctx.mfa;
  const [codes, prescriptions, referrals, destinations] = await Promise.all([
    canDocument ? loadCodeLists() : Promise.resolve(null),
    loadPatientPrescriptions(ctx.patient_id),
    loadPatientReferrals(ctx.patient_id),
    canDocument ? loadDestinations() : Promise.resolve([]),
  ]);
  const encounter = chart.encounters.find((e) => e.id === ctx.encounter_id);
  const myDraft = encounter?.notes.find((n) => n.status === 'draft');
  const signedHere = encounter?.notes.filter((n) => n.status === 'signed').length ?? 0;

  const actions = canDocument
    ? (kind: string, entryId: string) => (
        <details className="mt-2">
          <summary className="inline-flex min-h-12 cursor-pointer items-center text-sm font-semibold text-brand-700">
            {t('entry.correct')}
          </summary>
          <div className="mt-2 space-y-4 rounded-xl border border-amber-200 bg-amber-50/60 p-4">
            {kind === 'note' ? (
              (() => {
                const note = encounter?.notes.find((n) => n.id === entryId);
                return note && note.status === 'signed' ? (
                  <AmendNoteForm
                    encounterId={ctx.encounter_id}
                    targetId={entryId}
                    body={note.body}
                  />
                ) : null;
              })()
            ) : (ENTRY_KINDS as readonly string[]).includes(kind) && codes ? (
              <EntryForm
                kind={kind as EntryKind}
                encounterId={ctx.encounter_id}
                codes={codes[kind as EntryKind]}
                amendsId={entryId}
              />
            ) : null}
            <InErrorForm kind={kind} targetId={entryId} encounterId={ctx.encounter_id} />
          </div>
        </details>
      )
    : undefined;

  return (
    <>
      <PatientBanner patient={chart.patient} allergies={chart.allergies} />
      <div className="mx-auto max-w-6xl space-y-6 px-4 py-6">
        <nav aria-label={t('consultation.breadcrumb')} className="text-sm">
          <Link
            href="/clinician/consultations"
            className="font-medium text-brand-700 hover:underline"
          >
            {t('consultation.back')}
          </Link>
        </nav>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="text-2xl font-bold text-ink-900">{t('consultation.title')}</h1>
            <p className="text-ink-600">
              {t('consultation.started', {
                when: format.dateTime(new Date(ctx.started_at), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                  timeZone: TIME_ZONE,
                }),
              })}
              {' · '}
              {t(`status.${ctx.status}`)}
            </p>
            <p className="text-sm text-ink-600">
              {t('consultation.asOf', {
                time: format.dateTime(new Date(), { timeStyle: 'short', timeZone: TIME_ZONE }),
              })}{' '}
              <Link
                href={`/clinician/consultations/${ctx.encounter_id}`}
                className="font-medium text-brand-700 underline"
              >
                {t('consultation.refresh')}
              </Link>
            </p>
          </div>
          {canDocument && ctx.status === 'in_progress' ? (
            <FinishForm encounterId={ctx.encounter_id} />
          ) : null}
        </div>

        <AllergyPanel allergies={chart.allergies} actions={actions} />

        <RemotePanel encounterId={ctx.encounter_id} />

        {!ctx.mfa ? (
          <p role="alert" className="rounded-xl bg-amber-50 px-4 py-3 font-medium text-amber-900">
            {t('consultation.needMfa')}
          </p>
        ) : null}
        {!ctx.open ? (
          <p role="status" className="rounded-xl bg-slate-100 px-4 py-3 text-ink-800">
            {t('consultation.closed')}
          </p>
        ) : null}

        {ctx.open && !identified ? (
          <Card className="border-2 border-brand-600">
            <h2 className="flex items-center gap-2 text-lg font-bold text-ink-900">
              <Icon name="shield" className="h-5 w-5 text-brand-700" />
              {t('identity.title')}
            </h2>
            <p className="mt-1 mb-4 text-ink-700">{t('identity.intro')}</p>
            <IdentityForm encounterId={ctx.encounter_id} />
          </Card>
        ) : (
          <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_24rem]">
            <div className="space-y-6">
              <ChartView chart={chart} mode="clinician" actions={actions} />
              <ConsultationLab
                encounterId={ctx.encounter_id}
                patientId={ctx.patient_id}
                canOrder={canDocument}
              />
              <ConsultationFollowUp
                encounterId={ctx.encounter_id}
                patientId={ctx.patient_id}
                patientName={[
                  chart.patient.given_names,
                  chart.patient.family_name,
                  chart.patient.jorapha_id,
                ]
                  .filter(Boolean)
                  .join(' ')}
                canPlan={canDocument}
              />
              <Card>
                <h2 className="text-lg font-bold text-ink-900">
                  {t('orders.prescriptions.title')}
                </h2>
                <div className="mt-3">
                  {prescriptions.ok ? (
                    <PrescriptionList
                      prescriptions={prescriptions.value}
                      mode="clinician"
                      encounterId={ctx.encounter_id}
                    />
                  ) : (
                    <p role="alert" className="text-ink-700">
                      {t('orders.loadFailed')}
                    </p>
                  )}
                </div>
              </Card>
              <Card>
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <h2 className="text-lg font-bold text-ink-900">
                    {t('orders.patientReferrals.title')}
                  </h2>
                  <Link
                    href="/clinician/referrals"
                    className="inline-flex min-h-12 items-center font-semibold text-brand-700 underline"
                  >
                    {t('orders.referrals.manage')}
                  </Link>
                </div>
                <div className="mt-3">
                  {referrals.ok ? (
                    <PatientReferralList referrals={referrals.value} />
                  ) : (
                    <p role="alert" className="text-ink-700">
                      {t('orders.loadFailed')}
                    </p>
                  )}
                </div>
              </Card>
            </div>
            {canDocument && codes ? (
              <aside aria-label={t('consultation.document')} className="space-y-6">
                <Card>
                  <h2 className="text-lg font-bold text-ink-900">{t('notes.title')}</h2>
                  <div className="mt-3">
                    <NoteEditor
                      key={myDraft?.id ?? `new-${String(signedHere)}`}
                      encounterId={ctx.encounter_id}
                      draftId={myDraft?.id}
                      draftBody={myDraft?.body}
                    />
                  </div>
                </Card>
                <Card>
                  <h2 className="text-lg font-bold text-ink-900">{t('entry.title')}</h2>
                  <div className="mt-3 space-y-3">
                    {ENTRY_KINDS.map((kind) => (
                      <details key={kind} className="rounded-xl border border-slate-200 p-3">
                        <summary className="flex min-h-12 cursor-pointer items-center font-semibold text-ink-900">
                          {t(`entry.add.${kind}`)}
                        </summary>
                        <div className="mt-3">
                          <EntryForm
                            kind={kind}
                            encounterId={ctx.encounter_id}
                            codes={codes[kind]}
                          />
                        </div>
                      </details>
                    ))}
                  </div>
                  <p className="mt-4 text-sm text-ink-600">{t('entry.documentsLater')}</p>
                </Card>
                <Card>
                  <h2 className="text-lg font-bold text-ink-900">{t('orders.prescribe.title')}</h2>
                  <p className="mt-1 text-sm text-ink-600">{t('orders.prescribe.intro')}</p>
                  <div className="mt-3">
                    <PrescribeForm encounterId={ctx.encounter_id} medicines={codes.medication} />
                  </div>
                </Card>
                <Card>
                  <h2 className="text-lg font-bold text-ink-900">{t('orders.refer.title')}</h2>
                  <div className="mt-3">
                    {destinations.length ? (
                      <ReferralForm encounterId={ctx.encounter_id} destinations={destinations} />
                    ) : (
                      <p className="text-ink-700">{t('orders.refer.noDestination')}</p>
                    )}
                  </div>
                </Card>
              </aside>
            ) : null}
          </div>
        )}
      </div>
    </>
  );
}
