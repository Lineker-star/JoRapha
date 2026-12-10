/** Roles a platform administrator can give testers in a test environment (migration 0024). */
export const TEST_ROLES = [
  'records_reviewer',
  'platform_support',
  'platform_admin',
  'facility_admin',
  'clinician',
  'chw',
  'chw_supervisor',
  'lab_staff',
  'pharmacy_staff',
] as const;
export const ORG_ROLES: readonly string[] = [
  'facility_admin',
  'clinician',
  'chw',
  'chw_supervisor',
  'lab_staff',
  'pharmacy_staff',
];
