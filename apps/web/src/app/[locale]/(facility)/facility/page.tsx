import { getTranslations } from 'next-intl/server';

import { AreaHome } from '@/components/AreaHome';
import { type DayRow, DayOverview } from '@/components/scheduling/DayOverview';
import { EmptyState } from '@/components/ui/Card';
import { DashboardTile } from '@/components/ui/DashboardTile';
import type { IconName } from '@/components/ui/Icon';
import { resolveLocaleParam, type LocaleParams } from '@/i18n/params';
import type { Role } from '@/lib/access';
import { getAuthState } from '@/lib/auth/session';
import { myAdminFacilities } from '@/lib/scheduling/facilities';
import { doualaToday } from '@/lib/scheduling/rules';
import { createSupabaseServerClient } from '@/lib/supabase/server';

type Tool =
  | 'schedule'
  | 'approvals'
  | 'staff'
  | 'referrals'
  | 'lab'
  | 'pharmacy'
  | 'community'
  | 'payments'
  | 'follow-ups'
  | 'profile'
  | 'reports';

const TOOLS: { key: Tool; icon: IconName; roles: readonly Role[] }[] = [
  { key: 'schedule', icon: 'calendar', roles: ['facility_admin'] },
  { key: 'approvals', icon: 'check', roles: ['facility_admin'] },
  { key: 'profile', icon: 'building', roles: ['facility_admin'] },
  { key: 'staff', icon: 'users', roles: ['facility_admin'] },
  { key: 'referrals', icon: 'share', roles: ['facility_admin'] },
  { key: 'follow-ups', icon: 'clipboard', roles: ['facility_admin'] },
  { key: 'lab', icon: 'flask', roles: ['facility_admin', 'lab_staff'] },
  { key: 'pharmacy', icon: 'pill', roles: ['facility_admin', 'pharmacy_staff'] },
  { key: 'community', icon: 'heart', roles: ['facility_admin', 'chw_supervisor'] },
  { key: 'payments', icon: 'wallet', roles: ['facility_admin'] },
  { key: 'reports', icon: 'chart', roles: ['facility_admin'] },
];

/** The next 28 days of every facility I administer, or null when one of them could not be read. No patient names. */
async function facilityWeek(userId: string): Promise<DayRow[] | null> {
  try {
    const supabase = await createSupabaseServerClient();
    const lists = await Promise.all(
      (await myAdminFacilities(userId)).map((f) =>
        supabase
          .schema('api')
          .rpc('facility_schedule', { p_organization_id: f.id, p_from: doualaToday(), p_days: 28 }),
      ),
    );
    if (lists.some((l) => l.error)) return null;
    return lists
      .flatMap((l) => l.data as (DayRow & { practitioner_name: string | null })[])
      .map((r) => ({ ...r, who: r.practitioner_name }));
  } catch {
    return null;
  }
}

/** Facility home: the day for an administrator, and for each person only the tools of their role. */
export default async function FacilityAreaPage({ params }: LocaleParams) {
  await resolveLocaleParam(params);
  const t = await getTranslations();
  const { roles, userId } = await getAuthState();
  const tools = TOOLS.filter((x) => x.roles.some((r) => roles.includes(r)));
  return (
    <AreaHome
      image="/images/photos/team-video.webp"
      title={t('areas.facility.title')}
      intro={t('dashboard.facility.intro')}
      eyebrow={t('dashboard.greeting')}
      icon="building"
      tools={t('staffHome.tools')}
      overview={
        roles.includes('facility_admin') ? (
          <DayOverview rows={await facilityWeek(userId ?? '')} href="/facility/schedule" />
        ) : null
      }
    >
      {tools.length === 0 ? (
        <EmptyState icon="building" title={t('dashboard.facility.noRole')} />
      ) : null}
      {tools.map(({ key, icon }) => (
        <DashboardTile
          key={key}
          href={`/facility/${key}`}
          icon={icon}
          title={t(`dashboard.facility.${key}.title`)}
          text={t(`dashboard.facility.${key}.text`)}
        />
      ))}
    </AreaHome>
  );
}
