import { getFormatter, getTranslations } from 'next-intl/server';

import { FormMessage } from '@/components/auth/FormParts';
import {
  ApplicationWizard,
  InfoResponseForm,
  RenewalForm,
} from '@/components/credentialing/ApplicationWizard';
import { Notices } from '@/components/credentialing/Notices';
import { AffiliationForm } from '@/components/credentialing/ReviewForms';
import { buttonClass } from '@/components/ui/Button';
import { HeaderArt } from '@/components/ui/HeaderArt';
import { Icon } from '@/components/ui/Icon';
import { Link, redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { getAuthState } from '@/lib/auth/session';
import {
  type AffiliationReasonCode,
  type PractitionerStatus,
  STAFF_ROLES,
} from '@/lib/credentialing/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

interface CredentialRow {
  id: string;
  kind: 'registration' | 'licence' | 'qualification' | 'specialty';
  issuer: string;
  number: string | null;
  verification_status:
    'submitted' | 'under_review' | 'verified' | 'rejected' | 'expired' | 'superseded';
  supersedes_id: string | null;
  expires_on: string | null;
}

interface ReviewRow {
  id: string;
  credential_id: string | null;
  decision: 'start_review' | 'approve' | 'reject' | 'request_info' | 'activate' | 'suspend';
  notes: string | null;
  decided_at: string;
}

interface InvitationRow {
  expires_at: string;
  id: string;
  organization_name: string;
  role_code: string;
}

/**
 * Clinician application (Step 2.3). Outside /clinician: applicants get the clinician role only on activation.
 * It needs a sign-in and MFA, like every staff screen; the database enforces the same.
 */
export default async function ApplyPage({ params }: LocaleParams) {
  const locale = await resolveLocaleParam(params);
  const t = await getTranslations('credentialing');
  const { signedIn, userId, aal } = await getAuthState();
  const next = encodeURIComponent(`/${locale}/apply`);

  if (!signedIn || !userId) {
    return (
      <div className="mx-auto grid max-w-6xl items-center gap-10 px-4 py-10 sm:py-16 lg:grid-cols-2">
        <div>
          <h1 className="text-3xl font-semibold text-brand-950 sm:text-5xl">{t('apply.title')}</h1>
          <p className="mt-4 text-ink-700 sm:text-lg">{t('apply.intro')}</p>
          <ol className="mt-8 space-y-3">
            {(['stepAccount', 'stepMfa', 'stepDocuments'] as const).map((s, i) => (
              <li key={s} className="flex items-start gap-3">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-200 font-semibold text-brand-950">
                  {i + 1}
                </span>
                <span className="pt-1 text-ink-700">{t(`apply.${s}`)}</span>
              </li>
            ))}
          </ol>
          <div className="mt-8">
            <Link href={`/sign-in?next=${next}`} className={buttonClass('gold')}>
              {t('apply.signIn')}
              <Icon name="arrowRight" />
            </Link>
          </div>
        </div>
        <div className="hidden aspect-[4/3] items-center justify-center overflow-hidden rounded-[2rem] border-4 border-white bg-gradient-to-br from-brand-200 to-brand-100 shadow-lift lg:flex">
          <HeaderArt icon="stethoscope" className="relative scale-125" />
        </div>
      </div>
    );
  }
  if (aal !== 'aal2') redirect({ href: `/mfa?next=${next}`, locale });

  const supabase = await createSupabaseServerClient();
  const provider = supabase.schema('provider');
  const mine = await supabase.schema('api').rpc('my_application');
  // Never show an empty form because a read failed: the person may already have applied.
  if (mine.error) throw new Error('could not read the application');
  const application = (
    mine.data as {
      id: string;
      status: PractitionerStatus;
      status_reason: string | null;
      can_practise: boolean;
    }[]
  )[0];

  if (!application) {
    const facilities = await provider
      .from('organization')
      .select('id, name')
      .eq('status', 'active')
      .eq('verification_status', 'verified')
      .in('kind', ['hospital', 'health_centre', 'clinic'])
      .order('name');
    if (facilities.error) throw new Error('could not read the facilities');
    return (
      <section className="mx-auto max-w-2xl space-y-6 px-4 py-10">
        <h1 className="text-2xl font-semibold tracking-tight">{t('apply.title')}</h1>
        <ApplicationWizard facilities={facilities.data as { id: string; name: string }[]} />
      </section>
    );
  }

  const credentials = await provider
    .from('credential')
    .select('id, kind, issuer, number, verification_status, supersedes_id, expires_on')
    .eq('practitioner_id', application.id)
    .order('kind', { ascending: false });
  if (credentials.error) throw new Error('could not read the credentials');
  const invited = await supabase.schema('api').rpc('my_invitations');
  if (invited.error) throw new Error('could not read the invitations');
  const invitations = invited.data as InvitationRow[];
  const [workplaces, reviewed, affiliation] = await Promise.all([
    supabase.schema('api').rpc('my_workplaces'),
    provider
      .from('verification_review')
      .select('id, credential_id, decision, notes, decided_at')
      .eq('practitioner_id', application.id)
      .order('decided_at', { ascending: false }),
    provider
      .from('affiliation')
      .select('status, reason, reason_code')
      .eq('practitioner_id', application.id)
      .eq('initiated_by', 'practitioner')
      .maybeSingle(),
  ]);
  if (workplaces.error || reviewed.error || affiliation.error) {
    throw new Error('could not read the application status');
  }
  const places = workplaces.data as { organization_name: string; role_code: string }[];
  const reviews = reviewed.data as ReviewRow[];
  const facility = affiliation.data as {
    status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'withdrawn';
    reason: string | null;
    reason_code: AffiliationReasonCode | null;
  } | null;
  const format = await getFormatter();
  const day = (value: string) =>
    format.dateTime(new Date(`${value}T00:00:00Z`), { dateStyle: 'medium', timeZone: 'UTC' });
  const rows = credentials.data as CredentialRow[];
  const renewing = rows.some((c) => c.supersedes_id && c.verification_status === 'under_review');
  const current = rows.find(
    (c) => c.kind === 'registration' && c.verification_status === 'verified',
  );
  const roleLabel = (code: string) => {
    const known = STAFF_ROLES.find((role) => role === code);
    return known ? t(`roles.${known}`) : code;
  };
  const label = (c: CredentialRow) =>
    [t(`kinds.${c.kind}`), c.issuer, c.number].filter(Boolean).join(' · ');
  const reviewable = rows.filter((c) => c.verification_status === 'under_review');
  // Between an expiry and the daily job the stored status is still "active": show what is true now.
  const status =
    application.status === 'active' && !application.can_practise ? 'expired' : application.status;
  const beforeActivation = ['applied', 'under_review', 'more_info_requested', 'verified'].includes(
    application.status,
  );
  const blocked =
    facility !== null && ['declined', 'withdrawn', 'cancelled'].includes(facility.status);
  const showReason = ['more_info_requested', 'rejected', 'suspended'].includes(application.status);

  return (
    <>
      <Notices />
      <section className="mx-auto max-w-2xl space-y-6 px-4 py-10">
        <h1 className="text-2xl font-semibold tracking-tight">{t('apply.mine')}</h1>
        <div className="space-y-2 rounded-2xl border border-slate-200/80 bg-white shadow-card p-5">
          <p className="font-semibold">{t(`status.${status}`)}</p>
          <p className="text-ink-600">
            {status === 'active' && places.length === 0
              ? t('apply.noWorkplace')
              : status === 'verified' && blocked
                ? t('apply.activationBlocked')
                : t(`statusHint.${status}`)}
          </p>
          {places.map((p) => (
            <p key={`${p.organization_name}-${p.role_code}`} className="font-medium">
              {p.organization_name}
              {' · '}
              {roleLabel(p.role_code)}
            </p>
          ))}
          {current?.expires_on ? (
            <p>{t('apply.validUntil', { date: day(current.expires_on) })}</p>
          ) : null}
          {beforeActivation && facility ? (
            <p>{t(`apply.facilityAnswer.${facility.status}`)}</p>
          ) : null}
          {beforeActivation && blocked && facility.reason ? (
            <p>{t('apply.facilityReason', { reason: facility.reason })}</p>
          ) : null}
          {beforeActivation && facility?.reason_code ? (
            <p>{t(`affiliation.reasonCodes.${facility.reason_code}`)}</p>
          ) : null}
        </div>
        {showReason && application.status_reason ? (
          <FormMessage tone="info">
            {t('apply.reason', { reason: application.status_reason })}
          </FormMessage>
        ) : null}
        <ul className="list-disc space-y-1 pl-5">
          {rows.map((c) => (
            <li key={c.id}>
              {label(c)}
              {' · '}
              {t(`credentialStatus.${c.verification_status}`)}
            </li>
          ))}
        </ul>
        {application.status === 'more_info_requested' && reviewable.length > 0 ? (
          <InfoResponseForm credentials={reviewable.map((c) => ({ id: c.id, label: label(c) }))} />
        ) : null}
        {invitations.map((i) => (
          <div
            key={i.id}
            className="space-y-3 rounded-2xl border border-slate-200/80 bg-white shadow-card p-4"
          >
            <p className="font-medium">
              {t('affiliation.invitation', {
                facility: i.organization_name,
                role: roleLabel(i.role_code),
              })}
            </p>
            <p className="text-sm text-ink-600">
              {t('affiliation.answerBefore', {
                date: format.dateTime(new Date(i.expires_at), { dateStyle: 'medium' }),
              })}
            </p>
            <AffiliationForm affiliationId={i.id} />
          </div>
        ))}
        {renewing && (status !== 'active' || !current) ? (
          <FormMessage tone="error">{t('renewal.tooLate')}</FormMessage>
        ) : null}
        {status === 'active' && current?.expires_on ? (
          renewing ? (
            <FormMessage tone="info">
              {t('renewal.pending', { date: day(current.expires_on) })}
            </FormMessage>
          ) : (
            <>
              <FormMessage tone="info">
                {t('renewal.deadline', { date: day(current.expires_on) })}
              </FormMessage>
              <RenewalForm issuer={current.issuer} number={current.number ?? ''} />
            </>
          )
        ) : null}
        {reviews.length > 0 ? (
          <div className="space-y-3">
            <h2 className="text-lg font-semibold">{t('apply.history')}</h2>
            <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200/80 bg-white shadow-card">
              {reviews.map((r) => (
                <li key={r.id} className="space-y-1 p-4 text-sm">
                  <p className="font-medium">
                    {r.credential_id ? t('renewal.label') : t('apply.applicationLabel')}
                    {' · '}
                    {t(`decisions.${r.decision}`)}
                    {' · '}
                    {format.dateTime(new Date(r.decided_at), { dateStyle: 'medium' })}
                  </p>
                  {r.notes ? <p>{r.notes}</p> : null}
                </li>
              ))}
            </ul>
          </div>
        ) : null}
      </section>
    </>
  );
}
