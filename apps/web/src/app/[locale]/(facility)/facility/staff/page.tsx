import { getFormatter, getTranslations } from 'next-intl/server';

import { Field } from '@/components/auth/FormParts';
import { buttonClass } from '@/components/credentialing/buttonClass';
import {
  AddStaffForm,
  AffiliationForm,
  EndStaffForm,
  WithdrawForm,
} from '@/components/credentialing/ReviewForms';
import { redirect } from '@/i18n/navigation';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import { requireArea } from '@/lib/auth/session';
import {
  type AffiliationReasonCode,
  likePattern,
  SPECIALTIES,
  STAFF_ROLES,
} from '@/lib/credentialing/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

type Props = LocaleParams & { searchParams: Promise<{ q?: string | string[] }> };

interface RoleRow {
  id: string;
  organization_id: string;
  role_code: string;
  status: 'active' | 'suspended';
  display_name: string | null;
  specialty_code: string | null;
  can_practise: boolean;
}

interface SentRow {
  id: string;
  organization_id: string;
  display_name: string;
  initiated_by: 'practitioner' | 'facility';
  role_code: string | null;
  status: 'pending' | 'accepted' | 'declined' | 'cancelled' | 'withdrawn' | 'expired';
  reason: string | null;
  reason_code: AffiliationReasonCode | null;
  legal_name: string | null;
  expires_at: string;
  can_withdraw: boolean;
}

interface RequestRow {
  id: string;
  organization_id: string;
  family_name: string;
  given_names: string;
  specialty_code: string | null;
}

/**
 * Staff list of my facilities (facility admins only). They confirm applicants who say they work there, invite
 * ACTIVE practitioners (who must accept), withdraw what is still open and end roles. There is no way to verify
 * credentials from here (BRS 7.1).
 */
export default async function StaffPage({ params, searchParams }: Props) {
  const locale = await resolveLocaleParam(params);
  const { userId, roles } = await requireArea('facility', locale);
  if (!roles.includes('facility_admin')) redirect({ href: '/no-access', locale });
  const t = await getTranslations('credentialing');
  const { q } = await searchParams;
  const query = typeof q === 'string' ? q.trim().slice(0, 100) : '';

  const supabase = await createSupabaseServerClient();
  const provider = supabase.schema('provider');
  const memberships = await supabase
    .schema('identity')
    .from('membership')
    .select('organization_id')
    .eq('user_account_id', userId ?? '')
    .eq('role', 'facility_admin')
    .eq('status', 'active');
  if (memberships.error) throw new Error('could not read the facilities');
  const ids = (memberships.data as { organization_id: string }[]).map((m) => m.organization_id);

  const [organizations, staff, sent, found] = await Promise.all([
    provider.from('organization').select('id, name').in('id', ids).order('name'),
    supabase.schema('api').rpc('facility_staff'),
    supabase.schema('api').rpc('facility_affiliations'),
    query.length >= 2
      ? provider
          .from('practitioner')
          .select('id, display_name, specialty_code')
          .eq('status', 'active')
          .ilike('display_name', likePattern(query))
          .order('display_name')
          .limit(10)
      : null,
  ]);
  if (organizations.error || staff.error || sent.error || found?.error) {
    throw new Error('could not read the staff list');
  }
  const waiting = await supabase.schema('api').rpc('facility_confirmation_requests');
  if (waiting.error) throw new Error('could not read the confirmation requests');
  const requests = waiting.data as RequestRow[];
  const rows = staff.data as RoleRow[];
  const affiliations = sent.data as SentRow[];
  const results = (found?.data ?? []) as {
    id: string;
    display_name: string;
    specialty_code: string | null;
  }[];
  const format = await getFormatter();
  const specialtyLabel = (code: string | null) => {
    const known = SPECIALTIES.find((x) => x === code);
    return known ? t(`specialties.${known}`) : t('review.notGiven');
  };
  const roleLabel = (code: string) => {
    const known = STAFF_ROLES.find((r) => r === code);
    return known ? t(`roles.${known}`) : code;
  };

  return (
    <section className="mx-auto max-w-3xl space-y-8 px-4 py-10">
      <div className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">{t('staff.title')}</h1>
        <p className="text-ink-600">{t('staff.intro')}</p>
      </div>

      <form method="get" className="space-y-3">
        <Field
          label={t('staff.search')}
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
        <p className="text-ink-600">{t('staff.noResult')}</p>
      ) : null}

      {(organizations.data as { id: string; name: string }[]).map((org) => {
        const members = rows.filter((r) => r.organization_id === org.id);
        return (
          <div key={org.id} className="space-y-4">
            <h2 className="text-lg font-semibold">{org.name}</h2>
            {requests
              .filter((x) => x.organization_id === org.id)
              .map((x) => (
                <div key={x.id} className="space-y-3 rounded-2xl border border-amber-300 p-4">
                  <p className="font-medium">
                    {t('affiliation.request', {
                      name: `${x.family_name} ${x.given_names}`,
                      specialty: specialtyLabel(x.specialty_code),
                    })}
                  </p>
                  <p className="text-sm text-ink-600">{t('affiliation.requestHint')}</p>
                  <AffiliationForm affiliationId={x.id} />
                </div>
              ))}
            {results.map((p) => (
              <div key={p.id} className="space-y-3 rounded-2xl bg-surface-muted p-4">
                <p className="font-medium">
                  {p.display_name}
                  {' · '}
                  {specialtyLabel(p.specialty_code)}
                </p>
                <AddStaffForm practitionerId={p.id} organizationId={org.id} />
              </div>
            ))}
            {affiliations
              .filter((a) => a.organization_id === org.id)
              .map((a) => (
                <div
                  key={a.id}
                  className="space-y-3 rounded-2xl border border-slate-200/80 bg-white shadow-card p-4"
                >
                  <p className="font-medium">
                    {a.initiated_by === 'facility'
                      ? t('affiliation.sent', {
                          name: a.display_name,
                          role: roleLabel(a.role_code ?? ''),
                        })
                      : t('affiliation.confirmed', { name: a.legal_name ?? a.display_name })}
                  </p>
                  <p className="text-sm text-ink-600">
                    {t(`affiliation.status.${a.status}`)}
                    {a.status === 'pending'
                      ? ` · ${t('affiliation.answerBefore', {
                          date: format.dateTime(new Date(a.expires_at), { dateStyle: 'medium' }),
                        })}`
                      : null}
                  </p>
                  {a.reason ? <p className="text-sm">{a.reason}</p> : null}
                  {a.reason_code ? (
                    <p className="text-sm">{t(`affiliation.reasonCodes.${a.reason_code}`)}</p>
                  ) : null}
                  {a.can_withdraw ? <WithdrawForm affiliationId={a.id} /> : null}
                </div>
              ))}
            {members.length === 0 ? (
              <p className="text-ink-600">{t('staff.empty')}</p>
            ) : (
              <ul className="divide-y divide-slate-200 rounded-2xl border border-slate-200/80 bg-white shadow-card">
                {members.map((m) => (
                  <li key={m.id} className="space-y-3 p-4">
                    <p className="font-medium">
                      {m.display_name ?? t('staff.hiddenName')}
                      {' · '}
                      {specialtyLabel(m.specialty_code)}
                    </p>
                    <p className="text-sm text-ink-600">
                      {roleLabel(m.role_code)}
                      {' · '}
                      {t(m.can_practise ? 'staff.canPractise' : 'staff.cannotPractise')}
                    </p>
                    {/* Never end a role for someone who cannot be identified. */}
                    {m.display_name ? (
                      <EndStaffForm
                        roleId={m.id}
                        summary={[m.display_name, roleLabel(m.role_code), org.name].join(' · ')}
                      />
                    ) : null}
                  </li>
                ))}
              </ul>
            )}
          </div>
        );
      })}
    </section>
  );
}
