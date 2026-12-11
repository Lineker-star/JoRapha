// Sync protocol v2 envelope (Step 4.1). Keep in step with packages/sync/src/protocol.ts (a test compares them).
import { z } from 'npm:zod@4.6.7';

export const SYNC_LIMITS = { maxOps: 100, maxBytes: 1_048_576 } as const;

export const SYNC_ENTITIES = {
  household: ['insert', 'field_update'],
  patient_profile: ['field_update'],
  appointment_request: ['request'],
  visit: ['insert'],
} as const;

const uuid = z.guid();

export const operationV2 = z
  .object({
    op_id: uuid,
    device_id: uuid.optional(),
    idempotency_key: z.string().min(8).max(200),
    local_seq: z.number().int().min(0),
    schema_version: z.literal(1),
    entity: z.string().max(50),
    action: z.string().max(30),
    payload: z.record(z.string(), z.unknown()),
    client_created_at: z.iso.datetime({ offset: true }),
    base_row_version: z.number().int().positive().nullable().optional(),
  })
  .strict();

export const envelopeV2 = z
  .object({
    protocol: z.literal(2),
    device_id: uuid,
    ops: z.array(z.unknown()).min(1).max(SYNC_LIMITS.maxOps),
  })
  .strict();

export interface ResultV2 {
  op_id: unknown;
  status: 'accepted' | 'duplicate' | 'rejected' | 'conflict';
  reason_code: string | null;
  remedy: string | null;
  [key: string]: unknown;
}

/** Local check before the database: shape, entity/action allowed, and the op belongs to this device. */
export function checkOperation(raw: unknown, deviceId: string): string | null {
  const op = operationV2.safeParse(raw);
  if (!op.success) return 'INVALID_PAYLOAD';
  if (op.data.device_id !== undefined && op.data.device_id !== deviceId) return 'WRONG_DEVICE';
  const actions = (SYNC_ENTITIES as Record<string, readonly string[]>)[op.data.entity];
  if (!actions) return 'UNSUPPORTED_ENTITY';
  if (!actions.includes(op.data.action)) return 'UNSUPPORTED_OP';
  return null;
}
