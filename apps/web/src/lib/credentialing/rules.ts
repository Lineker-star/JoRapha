import { z } from 'zod';

/**
 * Pure rules of provider credentialing (Step 2.3): input validation and labels. The database decides who may do
 * what (migration 0018); these only give early, translated feedback.
 */
/** Uploads wait here until the Edge Function has checked and sealed them. */
export const DOCUMENTS_BUCKET = 'credential-documents';
/** Edge Function that seals uploads and opens documents, and the only bucket its links may point to. */
export const DOCUMENTS_FUNCTION = 'credential-documents';
export const SEALED_PATH_PREFIX = '/storage/v1/object/sign/credential-evidence/';
/** Reviewers see documents through links that stop working after 5 minutes (set by the Edge Function). */
export const DOCUMENT_URL_SECONDS = 300;
/** Same limits as the Storage bucket. */
export const MAX_DOCUMENT_BYTES = 10 * 1024 * 1024;
export const DOCUMENT_EXTENSIONS = {
  'application/pdf': 'pdf',
  'image/jpeg': 'jpg',
  'image/png': 'png',
} as const;
export type DocumentType = keyof typeof DOCUMENT_EXTENSIONS;

export const MAX_QUALIFICATIONS = 5;

export const SPECIALTIES = [
  'general_practice',
  'paediatrics',
  'obstetrics_gynaecology',
  'internal_medicine',
  'surgery',
  'nursing',
  'midwifery',
  'other',
] as const;

export const STAFF_ROLES = ['doctor', 'nurse', 'midwife', 'consultant'] as const;

export const PRACTITIONER_STATUSES = [
  'applied',
  'under_review',
  'more_info_requested',
  'verified',
  'active',
  'suspended',
  'expired',
  'rejected',
] as const;
export type PractitionerStatus = (typeof PRACTITIONER_STATUSES)[number];

/** Statuses waiting for a reviewer, in the order the queue shows them. */
export const QUEUE_STATUSES = [
  'applied',
  'under_review',
  'more_info_requested',
  'verified',
] as const satisfies readonly PractitionerStatus[];

export const uploadRequestSchema = z.object({
  type: z.enum(Object.keys(DOCUMENT_EXTENSIONS) as [DocumentType, ...DocumentType[]]),
  size: z.number().int().positive().max(MAX_DOCUMENT_BYTES),
});

/** The only accepted object name (same rule as private.own_evidence_path): no encoded dots, query or nesting. */
export const evidencePathSchema = z
  .string()
  .regex(/^[0-9a-f-]{36}\/[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(pdf|jpg|png)$/);

/** Version of the application the reviewer has on screen (api.get_applicant_identity). */
export const fileVersionSchema = z.string().regex(/^[0-9a-f]{32}$/);

const text = (min: number, max: number) => z.string().trim().min(min).max(max);
const optionalDate = z
  .union([z.literal(''), z.iso.date()])
  .optional()
  .transform((v) => v || null);

const credentialSchema = z
  .object({
    issuer: text(2, 200),
    number: text(1, 100),
    issuedOn: optionalDate,
    expiresOn: optionalDate,
    evidencePath: evidencePathSchema,
  })
  .refine((c) => !c.issuedOn || !c.expiresOn || c.expiresOn > c.issuedOn);

export const applicationSchema = z.object({
  familyName: text(1, 100),
  givenNames: text(1, 150),
  displayName: text(2, 200),
  phone: z.string(),
  specialty: z.enum(SPECIALTIES),
  organizationId: z.guid(),
  // Same rule as the database: other letters and symbols can look like Latin letters and hide a match.
  registration: credentialSchema.refine((c) =>
    /^[A-Za-z0-9 ./,:;#()_°'–—‐-]*$/.test(c.number.normalize('NFKC')),
  ),
  qualifications: z.array(credentialSchema).min(1).max(MAX_QUALIFICATIONS),
});
export type Application = z.infer<typeof applicationSchema>;

function credentialOf(form: FormData, prefix: string) {
  const get = (name: string) => form.get(`${prefix}.${name}`) ?? '';
  return {
    issuer: get('issuer'),
    number: get('number'),
    issuedOn: get('issuedOn'),
    expiresOn: get('expiresOn'),
    evidencePath: get('evidencePath'),
  };
}

/** Reads the wizard's form; null when something required is missing or malformed. */
export function parseApplication(form: FormData): Application | null {
  const qualifications = [];
  for (let i = 0; i < MAX_QUALIFICATIONS; i++) {
    if (form.has(`qualification${i}.issuer`)) {
      qualifications.push(credentialOf(form, `qualification${i}`));
    }
  }
  const parsed = applicationSchema.safeParse({
    familyName: form.get('familyName'),
    givenNames: form.get('givenNames'),
    displayName: form.get('displayName'),
    phone: form.get('phone') ?? '',
    specialty: form.get('specialty'),
    organizationId: form.get('organizationId'),
    registration: credentialOf(form, 'registration'),
    qualifications,
  });
  return parsed.success ? parsed.data : null;
}

/** Payload of api.submit_practitioner_application (p_credentials). */
export function credentialsPayload(app: Application) {
  const row = (kind: 'registration' | 'qualification', c: Application['registration']) => ({
    kind,
    issuer: c.issuer,
    number: c.number,
    issued_on: c.issuedOn,
    expires_on: c.expiresOn,
    evidence_path: c.evidencePath,
  });
  return [
    row('registration', app.registration),
    ...app.qualifications.map((q) => row('qualification', q)),
  ];
}

/** A decision must carry what the database will require (source and expiry, or a reason). */
export const decisionSchema = z.discriminatedUnion('decision', [
  z.object({
    decision: z.literal('approve'),
    source: text(3, 300),
    expiresOn: z.iso.date(),
    notes: z.string().trim().max(1000),
  }),
  z.object({
    decision: z.enum(['reject', 'request_info']),
    // practitioner.status_reason keeps 500 characters: longer text would be cut off for the applicant.
    notes: text(3, 500),
  }),
]);

/** Escapes LIKE wildcards so a search matches the typed text literally. */
export function likePattern(query: string): string {
  return `%${query.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}

/** Renewal form: the same fields as a registration in the application. */
export function parseRenewal(form: FormData): Application['registration'] | null {
  const parsed = credentialSchema.safeParse(credentialOf(form, 'renewal'));
  return parsed.success ? parsed.data : null;
}

/** Ids in a repeated field: confirmed documents ("confirmed") or the matches the reviewer saw ("match"). */
export function idsOf(form: FormData, field: 'confirmed' | 'match'): string[] {
  return form.getAll(field).filter((v): v is string => z.guid().safeParse(v).success);
}

/** A profession and one role the clinical lead approved for it; "profession:role" in the activation form. */
export interface ApprovedRole {
  profession: string;
  role: (typeof STAFF_ROLES)[number];
  label: string;
}

/** Code of provider.profession. */
export const professionSchema = z.string().regex(/^[a-z][a-z0-9_]{1,49}$/);

/** Reads "profession:role"; the database decides whether it is approved. */
export function parseProfessionRole(value: unknown) {
  if (typeof value !== 'string') return null;
  const [profession, role, ...rest] = value.split(':');
  const known = STAFF_ROLES.find((r) => r === role);
  return profession && known && rest.length === 0 && professionSchema.safeParse(profession).success
    ? { profession, role: known }
    : null;
}

/** Why the system closed a request (provider.affiliation.reason_code). */
export type AffiliationReasonCode =
  'invitation_expired' | 'access_ended' | 'role_ended' | 'application_rejected';

export type CredentialingError =
  | 'applicationExists'
  | 'directoryChanged'
  | 'newCheckRequired'
  | 'facilityNotFound'
  | 'documentChanged'
  | 'documentQuarantined'
  | 'accessSuspended'
  | 'infectedDocument'
  | 'unscannableDocument'
  | 'roleNotApproved'
  | 'scanUnavailable'
  | 'accountNotActive'
  | 'matchReasonRequired'
  | 'duplicateRegistration'
  | 'invitationExpired'
  | 'registrationMismatch'
  | 'uploadLimit'
  | 'documentMissing'
  | 'documentNotOpened'
  | 'documentsNotConfirmed'
  | 'facilityNotConfirmed'
  | 'newDocumentRequired'
  | 'renewalExists'
  | 'scannerNotConfigured'
  | 'identityMismatch'
  | 'invalidApplication'
  | 'invalidDecision'
  | 'invalidDocument'
  | 'invalidPhone'
  | 'mfaRequired'
  | 'notAllowed'
  | 'practitionerNotActive'
  | 'reasonRequired'
  | 'roleExists'
  | 'staleFile'
  | 'stateChanged'
  | 'uploadFailed'
  | 'tryAgain';

/** Database error -> message key. Never shows the raw error. */
export function errorKey(error: { code?: string; message?: string }): CredentialingError {
  switch (error.message) {
    case 'MFA_REQUIRED':
      return 'mfaRequired';
    case 'APPLICATION_EXISTS':
      return 'applicationExists';
    case 'INVALID_APPLICATION':
      return 'invalidApplication';
    case 'PRACTITIONER_NOT_ACTIVE':
      return 'practitionerNotActive';
    case 'STALE_FILE':
      return 'staleFile';
    case 'DOCUMENT_QUARANTINED':
      return 'documentQuarantined';
    case 'DOCUMENT_CHANGED':
      return 'documentChanged';
    case 'ACCESS_SUSPENDED':
      return 'accessSuspended';
    case 'ROLE_NOT_APPROVED':
      return 'roleNotApproved';
    case 'UNSCANNABLE_DOCUMENT':
      return 'unscannableDocument';
    case 'INFECTED_DOCUMENT':
      return 'infectedDocument';
    case 'SCAN_UNAVAILABLE':
      return 'scanUnavailable';
    case 'ACCOUNT_NOT_ACTIVE':
      return 'accountNotActive';
    case 'MATCH_REASON_REQUIRED':
      return 'matchReasonRequired';
    case 'DUPLICATE_REGISTRATION':
      return 'duplicateRegistration';
    case 'INVITATION_EXPIRED':
      return 'invitationExpired';
    case 'REGISTRATION_MISMATCH':
      return 'registrationMismatch';
    case 'UPLOAD_LIMIT':
      return 'uploadLimit';
    case 'DOCUMENTS_NOT_CONFIRMED':
      return 'documentsNotConfirmed';
    case 'DOCUMENT_NOT_OPENED':
      return 'documentNotOpened';
    case 'FACILITY_NOT_CONFIRMED':
      return 'facilityNotConfirmed';
    case 'NEW_DOCUMENT_REQUIRED':
      return 'newDocumentRequired';
    case 'RENEWAL_EXISTS':
      return 'renewalExists';
    case 'SCANNER_NOT_CONFIGURED':
      return 'scannerNotConfigured';
    case 'INVALID_DOCUMENT':
      return 'invalidDocument';
    case 'FORBIDDEN':
      return 'notAllowed';
    case 'DOCUMENT_MISSING':
      return 'documentMissing';
    case 'IDENTITY_MISMATCH':
      return 'identityMismatch';
    case 'NEW_CHECK_REQUIRED':
      return 'newCheckRequired';
    case 'DIRECTORY_CHANGED':
      return 'directoryChanged';
    case 'ROLE_EXISTS':
      return 'roleExists';
    case 'facility not found':
      return 'facilityNotFound';
  }
  if (error.code === '42501') return 'notAllowed';
  if (error.code === '22023') return 'stateChanged';
  return 'tryAgain';
}
