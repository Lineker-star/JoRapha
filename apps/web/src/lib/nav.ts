import type { Messages } from '@jorapha/i18n';

import type { IconName } from '@/components/ui/Icon';

import { STAFF_AREA_ROLES, type Role } from './access';
import type { AreaId } from './areas';

export type NavKey = keyof Messages['app']['nav'];
export type NavGroup = keyof Messages['app']['group'];

export interface NavItem {
  href: string;
  key: NavKey;
  icon: IconName;
  group: NavGroup;
  /** Shown only to these roles (the page and the database check again). */
  roles?: readonly Role[];
  /** One of the buttons at the bottom of a phone, in this order. */
  tab?: boolean;
  /** The raised button in the middle of the bar. */
  main?: boolean;
}

const COMMON: NavItem[] = [
  { href: '/directory', key: 'findCare', icon: 'mapPin', group: 'account' },
  { href: '/account/inbox', key: 'notifications', icon: 'bell', group: 'account' },
  { href: '/account', key: 'account', icon: 'lock', group: 'account' },
  { href: '/account/support', key: 'support', icon: 'message', group: 'account' },
  { href: '/help', key: 'help', icon: 'book', group: 'account' },
  { href: '/install', key: 'installApp', icon: 'download', group: 'account' },
];

const ADMIN: readonly Role[] = ['facility_admin'];
const PLATFORM: readonly Role[] = ['platform_admin'];
const TEAM: readonly Role[] = ['platform_admin', 'platform_support'];

const AREA_NAV: Record<AreaId, NavItem[]> = {
  patient: [
    { href: '/patient', key: 'home', icon: 'home', group: 'care', tab: true },
    {
      href: '/patient/appointments',
      key: 'appointments',
      icon: 'calendar',
      group: 'care',
      tab: true,
    },
    { href: '/patient/book', key: 'book', icon: 'plus', group: 'care', tab: true, main: true },
    { href: '/patient/health', key: 'health', icon: 'heart', group: 'care', tab: true },
    { href: '/patient/follow-ups', key: 'followUps', icon: 'clipboard', group: 'care' },
    { href: '/patient/content', key: 'learn', icon: 'book', group: 'care' },
    { href: '/patient/profile', key: 'profile', icon: 'user', group: 'me' },
    { href: '/patient/family', key: 'family', icon: 'users', group: 'me' },
  ],
  clinician: [
    { href: '/clinician', key: 'home', icon: 'home', group: 'practice', tab: true },
    {
      href: '/clinician/schedule',
      key: 'schedule',
      icon: 'calendar',
      group: 'practice',
      tab: true,
    },
    { href: '/clinician/queue', key: 'queue', icon: 'users', group: 'practice', tab: true },
    {
      href: '/clinician/consultations',
      key: 'consultations',
      icon: 'stethoscope',
      group: 'practice',
      tab: true,
    },
    { href: '/clinician/follow-ups', key: 'followUps', icon: 'clipboard', group: 'practice' },
    { href: '/clinician/referrals', key: 'referrals', icon: 'share', group: 'practice' },
    { href: '/clinician/availability', key: 'availability', icon: 'clock', group: 'practice' },
    { href: '/apply', key: 'application', icon: 'badgeCheck', group: 'professional' },
    { href: '/clinician/content', key: 'contentReview', icon: 'book', group: 'professional' },
    { href: '/clinician/assistant', key: 'assistant', icon: 'message', group: 'professional' },
  ],
  facility: [
    { href: '/facility', key: 'home', icon: 'home', group: 'services', tab: true },
    {
      href: '/facility/schedule',
      key: 'schedule',
      icon: 'calendar',
      group: 'services',
      roles: ADMIN,
      tab: true,
    },
    {
      href: '/facility/approvals',
      key: 'approvals',
      icon: 'check',
      group: 'services',
      roles: ADMIN,
      tab: true,
    },
    {
      href: '/facility/follow-ups',
      key: 'followUps',
      icon: 'clipboard',
      group: 'services',
      roles: ADMIN,
    },
    {
      href: '/facility/referrals',
      key: 'referrals',
      icon: 'share',
      group: 'services',
      roles: ADMIN,
    },
    {
      href: '/facility/lab',
      key: 'lab',
      icon: 'flask',
      group: 'services',
      roles: ['facility_admin', 'lab_staff'],
      tab: true,
    },
    {
      href: '/facility/pharmacy',
      key: 'pharmacy',
      icon: 'pill',
      group: 'services',
      roles: ['facility_admin', 'pharmacy_staff'],
      tab: true,
    },
    {
      href: '/facility/community',
      key: 'community',
      icon: 'heart',
      group: 'services',
      roles: ['facility_admin', 'chw_supervisor'],
      tab: true,
    },
    {
      href: '/facility/community/visits',
      key: 'visits',
      icon: 'clipboard',
      group: 'services',
      roles: ['chw_supervisor'],
      tab: true,
    },
    {
      href: '/facility/profile',
      key: 'facilityProfile',
      icon: 'building',
      group: 'team',
      roles: ADMIN,
    },
    { href: '/facility/staff', key: 'staff', icon: 'users', group: 'team', roles: ADMIN },
    { href: '/facility/payments', key: 'payments', icon: 'wallet', group: 'team', roles: ADMIN },
    { href: '/facility/reports', key: 'reports', icon: 'chart', group: 'team', roles: ADMIN },
    {
      href: '/facility/lab/settings',
      key: 'labSettings',
      icon: 'settings',
      group: 'team',
      roles: ADMIN,
    },
  ],
  admin: [
    { href: '/admin', key: 'home', icon: 'home', group: 'reviews', tab: true },
    {
      href: '/admin/verification',
      key: 'verification',
      icon: 'badgeCheck',
      group: 'reviews',
      roles: PLATFORM,
      tab: true,
    },
    {
      href: '/admin/records',
      key: 'records',
      icon: 'file',
      group: 'reviews',
      roles: ['records_reviewer'],
      tab: true,
    },
    {
      href: '/admin/break-glass',
      key: 'breakGlass',
      icon: 'alert',
      group: 'reviews',
      roles: PLATFORM,
      tab: true,
    },
    {
      href: '/admin/directory',
      key: 'directory',
      icon: 'mapPin',
      group: 'platform',
      roles: PLATFORM,
      tab: true,
    },
    {
      href: '/admin/support',
      key: 'requests',
      icon: 'message',
      group: 'reviews',
      roles: TEAM,
      tab: true,
    },
    {
      href: '/admin/incidents',
      key: 'incidents',
      icon: 'alert',
      group: 'reviews',
      roles: TEAM,
      tab: true,
    },
    {
      href: '/admin/audit',
      key: 'audit',
      icon: 'history',
      group: 'reviews',
      roles: PLATFORM,
    },
    {
      href: '/admin/reports',
      key: 'reports',
      icon: 'chart',
      group: 'platform',
      roles: PLATFORM,
    },
    {
      href: '/admin/facilities',
      key: 'facilities',
      icon: 'building',
      group: 'reviews',
      roles: PLATFORM,
    },
    {
      href: '/admin/places',
      key: 'places',
      icon: 'building',
      group: 'platform',
      roles: PLATFORM,
    },
    { href: '/admin/content', key: 'content', icon: 'book', group: 'platform', roles: PLATFORM },
    {
      href: '/admin/visit-content',
      key: 'visitContent',
      icon: 'clipboard',
      group: 'platform',
      roles: PLATFORM,
    },
    { href: '/admin/billing', key: 'billing', icon: 'wallet', group: 'platform', roles: PLATFORM },
    {
      href: '/admin/assistant',
      key: 'assistant',
      icon: 'message',
      group: 'platform',
      roles: PLATFORM,
    },
    { href: '/admin/test', key: 'test', icon: 'settings', group: 'platform', roles: PLATFORM },
  ],
};

/** Visitors use the same frame as everybody: one app, not a website in front of an app. */
export const VISITOR_NAV: NavItem[] = [
  { href: '/', key: 'home', icon: 'home', group: 'discover', tab: true },
  { href: '/directory', key: 'findCare', icon: 'mapPin', group: 'discover', tab: true },
  { href: '/patient/book', key: 'book', icon: 'plus', group: 'discover', tab: true, main: true },
  { href: '/sign-in', key: 'signIn', icon: 'user', group: 'discover', tab: true },
  { href: '/install', key: 'installApp', icon: 'download', group: 'discover' },
  { href: '/apply', key: 'joinClinician', icon: 'stethoscope', group: 'professional' },
  { href: '/register-facility', key: 'registerFacility', icon: 'building', group: 'professional' },
  { href: '/verify', key: 'checkPrescription', icon: 'pill', group: 'professional' },
  { href: '/help', key: 'help', icon: 'book', group: 'about' },
  { href: '/about', key: 'about', icon: 'heart', group: 'about' },
  { href: '/privacy', key: 'privacy', icon: 'shield', group: 'about' },
  { href: '/terms', key: 'terms', icon: 'file', group: 'about' },
];

const STAFF_AREAS = ['admin', 'facility', 'clinician'] as const;

/** The areas this person may open, the patient area first (it needs a sign-in only). */
export function areasFor(roles: readonly Role[]): AreaId[] {
  return [
    'patient',
    ...STAFF_AREAS.filter((a) => STAFF_AREA_ROLES[a].some((r) => roles.includes(r))).reverse(),
  ];
}

const inside = (path: string, href: string) => path === href || path.startsWith(`${href}/`);

/** The area whose menu is shown: the one in the address, else the person's main one. */
export function areaOf(path: string, roles: readonly Role[]): AreaId {
  const named = (['patient', ...STAFF_AREAS] as const).find((a) => inside(path, `/${a}`));
  return named ?? STAFF_AREAS.find((a) => areasFor(roles).includes(a)) ?? 'patient';
}

export function navFor(area: AreaId, roles: readonly Role[]): NavItem[] {
  return [...AREA_NAV[area], ...COMMON].filter(
    (i) => !i.roles || i.roles.some((r) => roles.includes(r)),
  );
}

/** At most four tabs; the fifth place is the menu. */
export const tabsOf = (items: NavItem[]) => items.filter((i) => i.tab).slice(0, 4);

/** The menu entry of a page: the longest address that contains it. An area's home matches only itself. */
export function activeItem(path: string, items: NavItem[]): NavItem | undefined {
  return items
    .filter((i) => (i.key === 'home' ? path === i.href : inside(path, i.href)))
    .sort((a, b) => b.href.length - a.href.length)[0];
}

/** Everything is shown inside the app frame, except the pages made to be printed. */
export const inApp = (path: string) =>
  !['/prescriptions', '/lab-label', '/receipt'].some((p) => inside(path, p));

/** Calls and conversations use the whole phone screen, like in any messaging app. */
export const fullScreen = (path: string) => /\/(?:call|messages)$/.test(path);
