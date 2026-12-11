import { getFormatter, getLocale, getTranslations } from 'next-intl/server';
import { z } from 'zod';

import { OpenDocument } from '@/components/credentialing/parts';
import { Field } from '@/components/auth/FormParts';
import { buttonClass } from '@/components/credentialing/buttonClass';
import {
  RenewalActions,
  ResetUploadsForm,
  ReviewActions,
  SuspendForm,
} from '@/components/credentialing/ReviewForms';
import { Link, redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import {
  type AffiliationReasonCode,
  type ApprovedRole,
  likePattern,
  type PractitionerStatus,
  QUEUE_STATUSES,
  SPECIALTIES,
} from '@/lib/credentialing/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

type Props = LocaleParams & {
  searchParams: Promise<{ id?: string | string[]; q?: string | string[] }>;
};

interface PractitionerRow {
  id: string;
  display_name: string;
  status: PractitionerStatus;
  specialty_code: string | null;
  created_at: string;
}

interface ApplicantRow {
  family_name: string;
  given_names: string;
  phone: string | null;
  message: string | null;
  facility_name: string | null;
  facility_kind: 'hospital' | 'health_centre' | 'clinic' | null;
  facility_listed: boolean;
  file_version: string;
}

interface CredentialRow {
  id: string;
  kind: 'registration' | 'licence' | 'qualification' | 'specialty';
  issuer: string;
  number: string | null;
  issued_on: string | null;
  expires_on: string | null;
  evidence_object_path: string | null;
  verification_status:
    'submitted' | 'under_review' | 'verified' | 'rejected' | 'expired' | 'superseded';
  supersedes_id: string | null;
}

/** Why a matching registration number did not stop an approval (reviewers only). */
interface MatchReviewRow {
  id: string;
  matched_practitioner_ids: string[];
  reason: string;
  reviewer_id: string;
  created_at: string;
}

interface ReviewRow {
  id: string;
  credential_id: string | null;
  decision: 'start_review' | 'approve' | 'reject' | 'request_info' | 'activate' | 'suspend';
  official_source_checked: string | null;
  credential_expires_on: string | null;
  notes: string | null;
  reviewer_id: string;
  decided_at: string;
}

async function Queue() {
  const t = await getTranslations('credentialing');
  const format = await getFormatter();
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase
    .schema('provider')
    .from('practitioner')
    .select('id, display_name, status, specialty_code, created_at')
    .in('status', [...QUEUE_STATUSES])
    .order('created_at')
    .limit(500);
  if (error) throw new Error('could not read the verification queue');
  const rows = data as PractitionerRow[];
  const pending = await supabase
    .schema('provider')
    .from('credential')
    .select(
      'id, practitioner_id, supersedes_id, practitioner:practitioner_id(display_name, status)',
    )
    .not('supersedes_id', 'is', null)
    .eq('verification_status', 'under_review')
    .order('created_at')
    .limit(500);
  if (pending.error) throw new Error('could not read the renewals');
  const found = pending.data as unknown as {
    id: string;
    practitioner_id: string;
    supersedes_id: string;
    practitioner: { display_name: string; status: PractitionerStatus } | null;
  }[];
  const replaced = await supabase
    .schema('provider')
    .from('credential')
    .select('id, expires_on, verification_status')
    .in(
      'id',
      found.map((r) => r.supersedes_id),
    );
  const eligibility = await Promise.all(
    found.map((r) =>
      supabase.schema('api').rpc('review_can_practise', { p_practitioner_id: r.practitioner_id }),
    ),
  );
  if (replaced.error || eligibility.some((e) => e.error)) {
    throw new Error('could not read the registrations being renewed');
  }
  const old = new Map(
    (replaced.data as { id: string; expires_on: string | null; verification_status: string }[]).map(
      (c) => [c.id, c],
    ),
  );
  // Soonest expiry first: approval is impossible once it has passed.
  const renewals = found
    .map((r, i) => ({
      ...r,
      expiresOn: old.get(r.supersedes_id)?.expires_on ?? '',
      open:
        eligibility[i]?.data === true &&
        old.get(r.supersedes_id)?.verification_status === 'verified',
    }))
    .sort((a, b) => a.expiresOn.localeCompare(b.expiresOn));
  const renewalSection = (items: typeof renewals, title: string) =>
    items.length === 0 ? null : (
      <div key={title} className="space-y-3">
        <h2 className="text-lg font-semibold">{title}</h2>
        <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200/80 bg-white shadow-card">
          {items.map((r) => (
            <li key={r.id}>
              <Link
                href={`/admin/verification?id=${r.practitioner_id}`}
                prefetch={false}
                className="flex min-h-12 flex-wrap items-center justify-between gap-2 p-4 hover:bg-surface-muted"
              >
                <span className="font-medium">
                  {r.practitioner?.display_name ?? t('review.notGiven')}
                </span>
                <span className="text-sm text-ink-600">
                  {t('renewal.currentExpiry', {
                    date: r.expiresOn
                      ? format.dateTime(new Date(`${r.expiresOn}T00:00:00Z`), {
                          dateStyle: 'medium',
                          timeZone: 'UTC',
                        })
                      : t('review.notGiven'),
                  })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  const renewalList =
    renewals.length === 0 ? null : (
      <>
        {renewalSection(
          renewals.filter((r) => r.open),
          t('renewal.queue'),
        )}
        {renewalSection(
          renewals.filter((r) => !r.open),
          t('renewal.queueClosed'),
        )}
      </>
    );
  if (rows.length === 0 && renewalList) return renewalList;
  if (rows.length === 0) return <p className="text-ink-600">{t('queue.empty')}</p>;

  const lists = QUEUE_STATUSES.map((status) => {
    const inStatus = rows.filter((r) => r.status === status);
    if (inStatus.length === 0) return null;
    return (
      <div key={status} className="space-y-3">
        <h2 className="text-lg font-semibold">{t(`status.${status}`)}</h2>
        <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200/80 bg-white shadow-card">
          {inStatus.map((r) => (
            <li key={r.id}>
              {/* No prefetch: opening an application is an audited read. */}
              <Link
                href={`/admin/verification?id=${r.id}`}
                prefetch={false}
                className="flex min-h-12 flex-wrap justify-between gap-2 p-4 hover:bg-surface-muted"
              >
                <span className="font-medium">{r.display_name}</span>
                <span className="text-sm text-ink-600">
                  {t('queue.appliedOn', {
                    date: format.dateTime(new Date(r.created_at), { dateStyle: 'medium' }),
                  })}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      </div>
    );
  });
  return (
    <>
      {renewalList}
      {lists}
    </>
  );
}

async function Review({ practitionerId }: { practitionerId: string }) {
  const t = await getTranslations('credentialing');
  const format = await getFormatter();
  const supabase = await createSupabaseServerClient();
  const provider = supabase.schema('provider');
  // The version is read FIRST. If anything changes while the rest loads, the page is newer than its version and
  // the database refuses the decision: it can never be the other way round.
  const identity = await supabase
    .schema('api')
    .rpc('get_applicant_identity', { p_practitioner_id: practitionerId });
  const [
    practitioner,
    credentials,
    reviews,
    affiliation,
    eligible,
    matched,
    matchReviews,
    professions,
    professionRoles,
    professionHistory,
  ] = await Promise.all([
    provider
      .from('practitioner')
      .select('id, display_name, status, specialty_code, created_at')
      .eq('id', practitionerId)
      .maybeSingle(),
    provider
      .from('credential')
      .select(
        'id, kind, issuer, number, issued_on, expires_on, evidence_object_path, verification_status, supersedes_id',
      )
      .eq('practitioner_id', practitionerId)
      .order('kind', { ascending: false }),
    provider
      .from('verification_review')
      .select(
        'id, credential_id, decision, official_source_checked, credential_expires_on, notes, reviewer_id, decided_at',
      )
      .eq('practitioner_id', practitionerId)
      .order('decided_at', { ascending: false }),
    provider
      .from('affiliation')
      .select('status, reason, reason_code')
      .eq('practitioner_id', practitionerId)
      .eq('initiated_by', 'practitioner')
      .maybeSingle(),
    supabase.schema('api').rpc('review_can_practise', { p_practitioner_id: practitionerId }),
    supabase.schema('api').rpc('registration_matches', { p_practitioner_id: practitionerId }),
    provider
      .from('registration_match_review')
      .select('id, matched_practitioner_ids, reason, reviewer_id, created_at')
      .eq('practitioner_id', practitionerId)
      .order('created_at', { ascending: false }),
    provider.from('profession').select('code, label_fr, label_en').order('code'),
    provider
      .from('profession_role')
      .select('profession_code, role_code')
      .eq('status', 'approved')
      .order('role_code'),
    provider
      .from('profession_verification')
      .select('id, profession_code, official_source, reviewer_id, created_at')
      .eq('practitioner_id', practitionerId)
      .order('position', { ascending: false }),
  ]);
  // A decision must never be taken on a partly loaded file.
  if (
    practitioner.error ||
    professionHistory.error ||
    identity.error ||
    credentials.error ||
    reviews.error ||
    affiliation.error ||
    eligible.error ||
    matched.error ||
    matchReviews.error ||
    professions.error ||
    professionRoles.error
  ) {
    throw new Error('could not read the application');
  }
  const locale = await getLocale();
  const labels = new Map(
    (professions.data as { code: string; label_fr: string; label_en: string }[]).map((p) => [
      p.code,
      locale === 'en' ? p.label_en : p.label_fr,
    ]),
  );
  const approvedRoles: ApprovedRole[] = (
    professionRoles.data as { profession_code: string; role_code: ApprovedRole['role'] }[]
  ).map((a) => ({
    profession: a.profession_code,
    role: a.role_code,
    label: labels.get(a.profession_code) ?? a.profession_code,
  }));
  const verifications = professionHistory.data as {
    id: string;
    profession_code: string;
    official_source: string;
    reviewer_id: string;
    created_at: string;
  }[];
  const row = practitioner.data as PractitionerRow | null;
  const person = (identity.data as ApplicantRow[])[0];
  if (!row || !person) return <p>{t('queue.notFound')}</p>;
  const facility = affiliation.data as {
    status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'withdrawn';
    reason: string | null;
    reason_code: AffiliationReasonCode | null;
  } | null;
  const confirmation = facility?.status ?? 'none';
  const canPractise = eligible.data === true;
  const matches = matched.data as {
    practitioner_id: string;
    display_name: string;
    status: PractitionerStatus;
    blocks: boolean;
  }[];
  // The stored status lags behind an expiry until the daily job.
  const liveStatus = row.status === 'active' && !canPractise ? 'expired' : row.status;
  const beforeActivation = ['applied', 'under_review', 'more_info_requested', 'verified'].includes(
    row.status,
  );
  const credentialLabel = (c: CredentialRow) =>
    [t(`kinds.${c.kind}`), c.issuer, c.number].filter(Boolean).join(' · ');
  const underReview = (credentials.data as CredentialRow[]).filter(
    (c) => c.verification_status === 'under_review',
  );
  const renewal = underReview.find((c) => c.supersedes_id);
  const renewed = (credentials.data as CredentialRow[]).find(
    (c) => c.id === renewal?.supersedes_id,
  );
  const canApproveRenewal = canPractise && renewed?.verification_status === 'verified';
  const specialty = SPECIALTIES.find((x) => x === row.specialty_code);
  const day = (value: string | null) =>
    value
      ? format.dateTime(new Date(`${value}T00:00:00Z`), { dateStyle: 'medium', timeZone: 'UTC' })
      : t('review.notGiven');

  return (
    <div className="space-y-8">
      <div className="space-y-1">
        <h2 className="text-xl font-semibold">
          {person.family_name} {person.given_names}
        </h2>
        <p className="text-ink-600">{t('review.publicName', { name: row.display_name })}</p>
        <p className="text-ink-600">
          {t('review.phone', { phone: person.phone ?? t('review.notGiven') })}
        </p>
        <p className="text-ink-600">
          {t('review.specialty', {
            specialty: specialty ? t(`specialties.${specialty}`) : t('review.notGiven'),
          })}
        </p>
        <p className="font-medium">
          {t('review.facility', {
            name: person.facility_name ?? t('review.notGiven'),
            kind: person.facility_kind
              ? t(`facilityKinds.${person.facility_kind}`)
              : t('review.notGiven'),
          })}
        </p>
        {beforeActivation ? (
          <p className="text-ink-600">
            {person.facility_name && !person.facility_listed
              ? t('review.facilityUnlisted')
              : t(`review.confirmation.${confirmation}`)}
          </p>
        ) : null}
        {beforeActivation && facility?.reason ? (
          <p>{t('apply.facilityReason', { reason: facility.reason })}</p>
        ) : null}
        {facility?.reason_code ? (
          <p>{t(`affiliation.reasonCodes.${facility.reason_code}`)}</p>
        ) : null}
        <p className="font-medium">{t(`status.${liveStatus}`)}</p>
        {matches.map((m) => (
          <p key={m.practitioner_id} role="alert" className="rounded-lg bg-red-50 p-3 text-red-900">
            {t(
              row.status !== 'under_review'
                ? 'review.duplicateNotice'
                : m.blocks
                  ? 'review.duplicateBlocks'
                  : 'review.duplicateWarning',
              { name: m.display_name, status: t(`status.${m.status}`) },
            )}{' '}
            <Link
              href={`/admin/verification?id=${m.practitioner_id}`}
              prefetch={false}
              className="font-medium underline"
            >
              {t('notices.openFile')}
            </Link>
          </p>
        ))}
        {person.message ? <p>{t('review.lastMessage', { message: person.message })}</p> : null}
      </div>

      <div className="space-y-3">
        <h3 className="text-lg font-semibold">{t('review.credentials')}</h3>
        <ul className="space-y-3">
          {(credentials.data as CredentialRow[]).map((c) => (
            <li
              key={c.id}
              className="space-y-3 rounded-2xl border border-slate-200/80 bg-white shadow-card p-4"
            >
              <p className="font-medium">{t(`kinds.${c.kind}`)}</p>
              <dl className="grid grid-cols-2 gap-x-6 gap-y-1 text-sm">
                <dt className="text-ink-600">{t('review.issuer')}</dt>
                <dd>{c.issuer}</dd>
                <dt className="text-ink-600">{t('review.number')}</dt>
                <dd>{c.number ?? t('review.notGiven')}</dd>
                <dt className="text-ink-600">{t('fields.issuedOn')}</dt>
                <dd>{day(c.issued_on)}</dd>
                <dt className="text-ink-600">{t('fields.expiresOn')}</dt>
                <dd>{day(c.expires_on)}</dd>
                <dt className="text-ink-600">{t('review.state')}</dt>
                <dd>{t(`credentialStatus.${c.verification_status}`)}</dd>
              </dl>
              {c.evidence_object_path ? (
                <OpenDocument key={c.evidence_object_path} credentialId={c.id} />
              ) : (
                <p className="text-sm text-ink-600">{t('document.none')}</p>
              )}
            </li>
          ))}
        </ul>
        <p className="text-sm text-ink-600">{t('document.linkHint')}</p>
      </div>

      <div className="space-y-3">
        <h3 className="text-lg font-semibold">{t('review.title')}</h3>
        {renewal && renewed ? (
          <div className="grid gap-3 rounded-2xl border border-slate-200/80 bg-white shadow-card p-4 sm:grid-cols-2">
            <p>
              {t('renewal.current', {
                label: credentialLabel(renewed),
                date: day(renewed.expires_on),
              })}
            </p>
            <p>
              {t('renewal.proposed', {
                label: credentialLabel(renewal),
                date: day(renewal.expires_on),
              })}
            </p>
          </div>
        ) : null}
        {renewal && !canApproveRenewal ? <p>{t('renewal.closed')}</p> : null}
        {renewal ? (
          <RenewalActions
            key={`renewal-${person.file_version}`}
            canApprove={canApproveRenewal}
            credentialId={renewal.id}
            fileVersion={person.file_version}
            label={credentialLabel(renewal)}
          />
        ) : (
          <ReviewActions
            key={person.file_version}
            approvedRoles={approvedRoles}
            verifiedProfession={verifications[0]?.profession_code ?? null}
            verifiedDocuments={(credentials.data as CredentialRow[])
              .filter((c) => c.verification_status === 'verified')
              .map((c) => ({ id: c.id, label: credentialLabel(c) }))}
            name={`${person.family_name} ${person.given_names}`}
            canApprove={!matches.some((m) => m.blocks)}
            matches={matches.map((m) => m.practitioner_id)}
            canActivate={confirmation === 'accepted' && person.facility_listed}
            documents={underReview.map((c) => ({ id: c.id, label: credentialLabel(c) }))}
            practitionerId={row.id}
            status={row.status}
            fileVersion={person.file_version}
          />
        )}
      </div>

      {row.status === 'active' || row.status === 'verified' ? (
        <div className="space-y-3 rounded-2xl border border-red-300 p-4">
          <h3 className="text-lg font-semibold">{t('suspend.title')}</h3>
          <SuspendForm
            key={`suspend-${row.id}-${person.file_version}`}
            practitionerId={row.id}
            name={`${person.family_name} ${person.given_names}`}
          />
        </div>
      ) : null}

      <details className="rounded-2xl border border-slate-200/80 bg-white shadow-card p-4">
        <summary className="min-h-12 cursor-pointer py-3 font-semibold">
          {t('uploadReset.title')}
        </summary>
        <ResetUploadsForm key={`reset-${row.id}`} practitionerId={row.id} />
      </details>

      {(matchReviews.data as MatchReviewRow[]).length > 0 ? (
        <div className="space-y-3">
          <h3 className="text-lg font-semibold">{t('review.matchHistory')}</h3>
          <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200/80 bg-white shadow-card">
            {(matchReviews.data as MatchReviewRow[]).map((r) => (
              <li key={r.id} className="space-y-1 p-4 text-sm">
                <p className="font-medium">
                  {format.dateTime(new Date(r.created_at), {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </p>
                <p className="text-ink-600">{t('review.reviewer', { id: r.reviewer_id })}</p>
                <p>{r.reason}</p>
                {r.matched_practitioner_ids.map((matchedId, i) => (
                  <Link
                    key={matchedId}
                    href={`/admin/verification?id=${matchedId}`}
                    prefetch={false}
                    className="mr-3 inline-flex min-h-12 items-center font-medium text-brand-700 underline"
                  >
                    {t('review.matchedFile', { number: i + 1 })}
                  </Link>
                ))}
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      {verifications.length > 0 ? (
        <div className="space-y-3">
          <h3 className="text-lg font-semibold">{t('profession.history')}</h3>
          <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200/80 bg-white shadow-card">
            {verifications.map((v, i) => (
              <li key={v.id} className="space-y-1 p-4 text-sm">
                <p className="font-medium">
                  {t(i === 0 ? 'profession.current' : 'profession.replaced', {
                    profession: labels.get(v.profession_code) ?? v.profession_code,
                    date: format.dateTime(new Date(v.created_at), {
                      dateStyle: 'medium',
                      timeStyle: 'short',
                    }),
                  })}
                </p>
                <p>{t('review.sourceValue', { source: v.official_source })}</p>
                <p className="text-ink-600">{t('review.reviewer', { id: v.reviewer_id })}</p>
              </li>
            ))}
          </ul>
        </div>
      ) : null}

      <div className="space-y-3">
        <h3 className="text-lg font-semibold">{t('review.history')}</h3>
        <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200/80 bg-white shadow-card">
          {(reviews.data as ReviewRow[]).map((r) => (
            <li key={r.id} className="space-y-1 p-4 text-sm">
              <p className="font-medium">
                {r.credential_id ? t('renewal.label') : t('apply.applicationLabel')}
                {' · '}
                {t(`decisions.${r.decision}`)}
                {' · '}
                {format.dateTime(new Date(r.decided_at), {
                  dateStyle: 'medium',
                  timeStyle: 'short',
                })}
              </p>
              <p className="text-ink-600">{t('review.reviewer', { id: r.reviewer_id })}</p>
              {r.official_source_checked ? (
                <p>{t('review.sourceValue', { source: r.official_source_checked })}</p>
              ) : null}
              {r.credential_expires_on ? (
                <p>{t('review.expiryValue', { date: day(r.credential_expires_on) })}</p>
              ) : null}
              {r.notes ? <p>{r.notes}</p> : null}
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

/** Finds any practitioner by public name: active ones are not in the queue but may need a suspension. */
async function Search({ query }: { query: string }) {
  const t = await getTranslations('credentialing');
  const supabase = await createSupabaseServerClient();
  const found =
    query.length >= 2
      ? await supabase
          .schema('provider')
          .from('practitioner')
          .select('id, display_name, status')
          .ilike('display_name', likePattern(query))
          .order('display_name')
          .limit(20)
      : null;
  if (found?.error) throw new Error('could not search practitioners');
  const results = (found?.data ?? []) as Pick<PractitionerRow, 'id' | 'display_name' | 'status'>[];
  return (
    <div className="space-y-3">
      <form method="get" className="space-y-3">
        <Field
          label={t('queue.search')}
          hint={t('staff.searchHint')}
          name="q"
          type="search"
          minLength={2}
          maxLength={100}
          defaultValue={query}
          required
        />
        <button type="submit" className={buttonClass('secondary')}>
          {t('staff.searchSubmit')}
        </button>
      </form>
      {query.length >= 2 && results.length === 0 ? (
        <p className="text-ink-600">{t('queue.noResult')}</p>
      ) : null}
      <ul className="space-y-2">
        {results.map((r) => (
          <li key={r.id}>
            <Link
              href={`/admin/verification?id=${r.id}`}
              prefetch={false}
              className="font-medium text-brand-700 underline"
            >
              {r.display_name}
              {' · '}
              {t('queue.recordedStatus', { status: t(`status.${r.status}`) })}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  );
}

/**
 * Verification queue (platform reviewers with MFA). The page has its own gate: Next.js renders a layout and its
 * page in parallel, so the admin layout alone does not stop this page from running. The database checks too.
 */
export default async function VerificationPage({ params, searchParams }: Props) {
  const locale = await resolveLocaleParam(params);
  const { roles } = await requireArea('admin', locale);
  // Platform support may open the admin area but never sees applicants (erd.md §4).
  if (!roles.includes('platform_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('credentialing');
  const { id, q } = await searchParams;
  const query = typeof q === 'string' ? q.trim().slice(0, 100) : '';
  const practitionerId = z.guid().safeParse(id);

  return (
    <section className="mx-auto max-w-3xl space-y-8 px-4 py-10">
      <h1 className="text-2xl font-semibold tracking-tight">{t('queue.title')}</h1>
      {practitionerId.success ? (
        <>
          <Link href="/admin/verification" className="font-medium text-brand-700 hover:underline">
            {t('queue.back')}
          </Link>
          {/* Keyed: nothing typed, ticked or opened for one person may carry over to another. */}
          <Review key={practitionerId.data} practitionerId={practitionerId.data} />
        </>
      ) : (
        <>
          <Search query={query} />
          <Queue />
        </>
      )}
    </section>
  );
}
