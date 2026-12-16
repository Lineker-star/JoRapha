import { FACILITY_TYPES, SERVICE_TYPES } from '@jorapha/domain';
import type { Messages } from '@jorapha/i18n';
import { z } from 'zod';

export const OWNERSHIPS = ['public', 'private', 'faith_based', 'association'] as const;
/** The ten regions, as stored and shown in the directory (0051). */
export const REGIONS = [
  'Adamaoua',
  'Centre',
  'Est',
  'Extrême-Nord',
  'Littoral',
  'Nord',
  'Nord-Ouest',
  'Ouest',
  'Sud',
  'Sud-Ouest',
] as const;
/** Checks that count for a new facility: never the applicant's word alone. */
export const REGISTRATION_SOURCES = ['phone_call', 'site_visit'] as const;
export const REGISTRATION_REFUSALS = [
  'not_reached',
  'licence_not_confirmed',
  'applicant_not_confirmed',
  'duplicate',
  'incomplete',
] as const;

/** State of a place that looks like the one applied for. */
export const MATCH_STATES = [
  'removed',
  'inactive',
  'closed',
  'suspended',
  'listed',
  'not_listed',
] as const;

/** Services one would not expect from this type of facility: the admin is asked to check them twice. */
export function unusualServices(
  kind: (typeof FACILITY_TYPES)[number],
  services: readonly (typeof SERVICE_TYPES)[number][],
) {
  const usual: Partial<Record<typeof kind, readonly string[]>> = {
    pharmacy: ['pharmacy', 'other'],
    laboratory: ['laboratory', 'other'],
  };
  const expected = usual[kind];
  return expected ? services.filter((s) => !expected.includes(s)) : [];
}

const application = z.object({
  id: z.guid(),
  status: z.enum(['pending', 'approved', 'refused', 'withdrawn']),
  submitted_at: z.string(),
  name: z.string(),
  kind: z.enum(FACILITY_TYPES),
  ownership: z.enum(OWNERSHIPS),
  licence_number: z.string(),
  phone: z.string(),
  address: z.string(),
  town: z.string(),
  region: z.enum(REGIONS),
  lat: z.number(),
  lng: z.number(),
  services: z.array(z.enum(SERVICE_TYPES)),
  hours: z.record(z.string(), z.string().nullable()).nullable(),
  contact_name: z.string(),
  contact_role: z.string(),
  decided_at: z.string().nullable(),
  refusal: z.enum(REGISTRATION_REFUSALS).nullable(),
  /** Only for the person who applied, while it waits. */
  check_code: z.string().optional(),
  codes_left: z.number().optional(),
});
export type FacilityApplication = z.infer<typeof application>;
export const myApplicationsSchema = z.array(application);

/** Two spellings of the same name: accents, case, order and extra spaces do not matter. */
export function sameName(a: string, b: string): boolean {
  const key = (s: string) =>
    s
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean)
      .sort()
      .join(' ');
  return key(a) === key(b);
}

const staffApplication = application.omit({ check_code: true }).extend({
  mine: z.boolean(),
  codes_left: z.number(),
  account_name: z.string().nullable(),
  other_applications: z.array(
    z.object({ name: z.string(), town: z.string(), submitted_at: z.string() }),
  ),
  similar: z.array(
    z.object({
      name: z.string(),
      organization: z.string(),
      town: z.string().nullable(),
      metres: z.number().nullable(),
      same_phone: z.boolean(),
      same_name: z.boolean(),
      same_licence: z.boolean(),
      state: z.enum(MATCH_STATES),
      /** A place removed for safety that this one matches: the approval is refused. */
      blocks: z.boolean(),
    }),
  ),
});
export type StaffApplication = z.infer<typeof staffApplication>;

export const applicationQueueSchema = z.object({
  total: z.number(),
  pending: z.array(staffApplication),
  recent: z.array(
    z.object({
      id: z.guid(),
      status: z.enum(['approved', 'refused']),
      name: z.string(),
      town: z.string(),
      decided_at: z.string(),
      refusal: z.enum(REGISTRATION_REFUSALS).nullable(),
      decided_by_name: z.string().nullable(),
    }),
  ),
});
export type ApplicationQueue = z.infer<typeof applicationQueueSchema>;

export type RegistrationError = keyof Messages['register']['errors'];
const CODES: Readonly<Record<string, RegistrationError>> = {
  NOT_ALLOWED: 'notAllowed',
  OWN_APPLICATION: 'ownApplication',
  INVALID: 'invalid',
  TOO_MANY: 'tooMany',
  ID_EXISTS: 'alreadySent',
  NOT_PENDING: 'notPending',
  SOURCE_REQUIRED: 'sourceRequired',
  CONFIRMATION_REQUIRED: 'confirmationRequired',
  APPLICANT_INACTIVE: 'applicantInactive',
  PLACE_REMOVED: 'placeRemoved',
  DUPLICATE_CHECK_REQUIRED: 'duplicateCheck',
  CODE_REQUIRED: 'codeRequired',
  CODE_LOCKED: 'codeLocked',
};
export function registrationErrorKey(error: {
  code?: string;
  message?: string;
}): RegistrationError {
  const known =
    error.message && Object.hasOwn(CODES, error.message) ? CODES[error.message] : undefined;
  return known ?? (error.code === '42501' ? 'notAllowed' : 'tryAgain');
}
