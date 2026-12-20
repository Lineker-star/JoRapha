'use server';

import { revalidatePath } from 'next/cache';
import { z } from 'zod';

import { normalizeCameroonPhone } from '@/lib/phone';
import { createSupabaseServerClient } from '@/lib/supabase/server';

import { type PayError, payErrorKey, type Quote } from './rules';

/*
 * Payments (Step 5.4). Every action runs with the caller's own session: the database (migration 0040) checks who may
 * price, pay or refund, and the payments-initiate Edge Function holds the provider's secret key. Nothing here can
 * mark a payment as paid: only the provider's signed webhook does.
 */

const PAYMENTS_FUNCTION = 'payments-initiate';
const id = z.guid();

async function functionError(error: unknown): Promise<PayError> {
  const response: unknown = (error as { context?: unknown }).context;
  if (!(response instanceof Response)) return 'tryAgain';
  const answer: unknown = await response.json().catch(() => null);
  const code = z.object({ error: z.string() }).safeParse(answer);
  return payErrorKey(code.success ? code.data.error : undefined);
}

/** Price disclosure before paying: the three lines, their sources and times. The id comes from the browser. */
export async function getQuote(
  quoteId: string,
  appointmentId: string,
): Promise<{ quote: Quote } | { error: PayError }> {
  if (!id.safeParse(quoteId).success || !id.safeParse(appointmentId).success)
    return { error: 'invalid' };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.schema('api').rpc('quote_appointment_payment', {
    p_quote_id: quoteId,
    p_appointment_id: appointmentId,
  });
  if (error) return { error: payErrorKey(error.message) };
  return { quote: data as Quote };
}

export interface PayState {
  error?: PayError;
  status?: 'pending' | 'failed';
}

/**
 * Starts the payment. The intent id and idempotency key come from the browser and are reused on a retry, so a lost
 * answer never charges twice (OFF-004). Answers "pending": the screen shows "paid" only once the server says so.
 */
export async function startPayment(_prev: PayState, form: FormData): Promise<PayState> {
  const p = z
    .object({
      quoteId: id,
      appointmentId: id,
      intentId: id,
      idempotencyKey: id,
      phone: z.string().max(30),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  const phone = normalizeCameroonPhone(p.data.phone);
  if (!phone || !/^\+2376\d{8}$/.test(phone)) return { error: 'phone' };
  const supabase = await createSupabaseServerClient();
  const { data, error } = await supabase.functions.invoke(PAYMENTS_FUNCTION, {
    body: {
      kind: 'payment',
      intentId: p.data.intentId,
      idempotencyKey: p.data.idempotencyKey,
      quoteId: p.data.quoteId,
      phone,
    },
  });
  if (error) return { error: await functionError(error) };
  const answer = z.object({ status: z.string() }).safeParse(data);
  revalidatePath('/[locale]/patient/appointments', 'page');
  return { status: answer.success && answer.data.status === 'failed' ? 'failed' : 'pending' };
}

export interface RefundState {
  error?: PayError;
  done?: boolean;
}

/** A facility admin asks for a refund (two-step sign-in, checked by the database), then it is sent to the provider. */
export async function requestRefund(_prev: RefundState, form: FormData): Promise<RefundState> {
  const p = z
    .object({
      refundId: id,
      invoiceId: id,
      amount: z.coerce.number().int().positive().max(10_000_000),
      reason: z.string().trim().min(5).max(300),
    })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  const supabase = await createSupabaseServerClient();
  const asked = await supabase.schema('api').rpc('request_refund', {
    p_refund_id: p.data.refundId,
    p_invoice_id: p.data.invoiceId,
    p_amount_xaf: p.data.amount,
    p_reason: p.data.reason,
  });
  if (asked.error) return { error: payErrorKey(asked.error.message) };
  const status = z.object({ status: z.string() }).safeParse(asked.data);
  if (status.success && status.data.status === 'requested') {
    const sent = await supabase.functions.invoke(PAYMENTS_FUNCTION, {
      body: { kind: 'refund', refundId: p.data.refundId },
    });
    if (sent.error) {
      const key = await functionError(sent.error);
      if (key !== 'inProgress') return { error: key };
    }
    const answer = z.object({ status: z.string() }).safeParse(sent.data);
    if (answer.success && answer.data.status === 'failed') {
      revalidatePath('/[locale]/facility/payments', 'page');
      return { error: 'refundRefused' };
    }
  }
  revalidatePath('/[locale]/facility/payments', 'page');
  return { done: true };
}

export interface IssueState {
  error?: 'invalid' | 'tryAgain';
  done?: boolean;
}

/** A platform admin closes a reconciliation issue with a note (audited). */
export async function resolveIssue(_prev: IssueState, form: FormData): Promise<IssueState> {
  const p = z
    .object({ issueId: id, note: z.string().trim().min(5).max(500) })
    .safeParse(Object.fromEntries(form));
  if (!p.success) return { error: 'invalid' };
  const supabase = await createSupabaseServerClient();
  const { error } = await supabase.schema('api').rpc('resolve_billing_issue', {
    p_issue_id: p.data.issueId,
    p_note: p.data.note,
  });
  if (error) return { error: 'tryAgain' };
  revalidatePath('/[locale]/admin/billing', 'page');
  return { done: true };
}
