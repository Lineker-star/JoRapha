// Payment adapters (Step 5.4, PRD-ID-011, migration 0040). One interface per provider so Notch Pay, CamPay or
// another Mobile Money aggregator can be added without touching payments-initiate or payments-webhook.
//
// Rules for every adapter:
// - the provider's secret key comes from Deno.env inside the adapter, never from the request or the client;
// - verifyWebhook returns null for anything it cannot authenticate (signature, timestamp, shape): nothing is
//   recorded for it;
// - never log the phone number, the amount with a name, or the provider's raw body.

export interface InitiateInput {
  intentId: string; // our reference, also the provider's idempotency key
  amountXaf: number;
  phone: string; // E.164, Cameroon
}

export interface RefundInput {
  refundId: string;
  paymentRef: string;
  amountXaf: number;
}

export interface SubmitResult {
  accepted: boolean;
  providerRef?: string;
  errorCode?: string;
}

export interface WebhookEvent {
  ourRef: string | null; // the intentId or refundId we gave the provider, when it echoes it
  eventId: string;
  kind: 'payment' | 'refund';
  providerRef: string;
  status: 'succeeded' | 'failed';
  amountXaf: number | null;
  rawStatus: string | null;
}

export interface PaymentAdapter {
  provider: string;
  initiate(input: InitiateInput): Promise<SubmitResult>;
  refund(input: RefundInput): Promise<SubmitResult>;
  verifyWebhook(headers: Headers, rawBody: string): Promise<WebhookEvent | null>;
}

export async function hmacHex(secret: string, text: string): Promise<string> {
  const key = await crypto.subtle.importKey(
    'raw',
    new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const sig = new Uint8Array(await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(text)));
  return [...sig].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export function safeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

const MAX_SKEW_SECONDS = 300;

/** Signs `<timestamp>.<body>`; the receiver refuses anything older than 5 minutes. */
export async function signedHeaders(secret: string, body: string): Promise<Record<string, string>> {
  const stamp = Math.floor(Date.now() / 1000).toString();
  return {
    'content-type': 'application/json',
    'x-jorapha-timestamp': stamp,
    'x-jorapha-signature': await hmacHex(secret, `${stamp}.${body}`),
  };
}

export async function verifySigned(
  secret: string,
  headers: Headers,
  rawBody: string,
): Promise<boolean> {
  const stamp = headers.get('x-jorapha-timestamp') ?? '';
  const signature = (headers.get('x-jorapha-signature') ?? '').toLowerCase();
  if (!/^\d{9,11}$/.test(stamp)) return false;
  if (!(Math.abs(Date.now() / 1000 - Number(stamp)) <= MAX_SKEW_SECONDS)) return false;
  return safeEqual(signature, await hmacHex(secret, `${stamp}.${rawBody}`));
}

function parseEvent(rawBody: string): WebhookEvent | null {
  let value: unknown;
  try {
    value = JSON.parse(rawBody);
  } catch {
    return null;
  }
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Record<string, unknown>;
  const text = (x: unknown, max: number) =>
    typeof x === 'string' && x.length > 0 && x.length <= max ? x : null;
  const eventId = text(v.event_id, 200);
  const providerRef = text(v.reference, 200);
  const kind = v.kind === 'payment' || v.kind === 'refund' ? v.kind : null;
  const status = v.status === 'succeeded' || v.status === 'failed' ? v.status : null;
  const amount =
    typeof v.amount_xaf === 'number' && Number.isInteger(v.amount_xaf) && v.amount_xaf >= 0
      ? v.amount_xaf
      : null;
  if (!eventId || !providerRef || !kind || !status) return null;
  const ourRef = text(v.our_ref, 36);
  return {
    ourRef: ourRef && /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(ourRef) ? ourRef : null,
    eventId,
    kind,
    providerRef,
    status,
    amountXaf: amount,
    rawStatus: text(v.raw_status, 60),
  };
}

/** Runs work after the response, kept alive by the Edge runtime. */
function later(work: () => Promise<void>): void {
  const job = new Promise((resolve) => setTimeout(resolve, 1500)).then(work);
  const runtime = (globalThis as { EdgeRuntime?: { waitUntil(p: Promise<unknown>): void } })
    .EdgeRuntime;
  runtime?.waitUntil(job);
}

/**
 * Sandbox: no money moves. It accepts the payment and, playing the provider, sends a signed webhook to
 * payments-webhook a moment later (succeeded; failed when the phone number ends in 000). Exercises the same
 * signature and idempotency path as a real provider. Needs PAYMENTS_SANDBOX_WEBHOOK_SECRET (each provider has its own).
 */
export function sandboxAdapter(): PaymentAdapter {
  const secret = () => Deno.env.get('PAYMENTS_SANDBOX_WEBHOOK_SECRET') ?? '';
  const webhookUrl = () =>
    `${Deno.env.get('SUPABASE_URL')}/functions/v1/payments-webhook?provider=sandbox`;
  async function simulate(
    kind: 'payment' | 'refund',
    reference: string,
    ourRef: string,
    amountXaf: number,
    ok: boolean,
  ) {
    const body = JSON.stringify({
      event_id: `sbx_evt_${crypto.randomUUID()}`,
      kind,
      reference,
      our_ref: ourRef,
      status: ok ? 'succeeded' : 'failed',
      amount_xaf: amountXaf,
      raw_status: ok ? 'SUCCESSFUL' : 'FAILED',
    });
    await fetch(webhookUrl(), {
      method: 'POST',
      headers: await signedHeaders(secret(), body),
      body,
    }).catch(() => null);
  }
  return {
    provider: 'sandbox',
    async initiate({ intentId, amountXaf, phone }) {
      if (secret().length < 32) return { accepted: false, errorCode: 'NOT_CONFIGURED' };
      const providerRef = `sbx_${crypto.randomUUID()}`;
      // The webhook arrives after the intent is recorded as pending (the caller awaits submit first).
      later(() => simulate('payment', providerRef, intentId, amountXaf, !phone.endsWith('000')));
      return { accepted: true, providerRef };
    },
    async refund({ refundId, amountXaf }) {
      if (secret().length < 32) return { accepted: false, errorCode: 'NOT_CONFIGURED' };
      const providerRef = `sbx_rf_${crypto.randomUUID()}`;
      later(() => simulate('refund', providerRef, refundId, amountXaf, true));
      return { accepted: true, providerRef };
    },
    async verifyWebhook(headers, rawBody) {
      const s = secret();
      if (s.length < 32 || !(await verifySigned(s, headers, rawBody))) return null;
      return parseEvent(rawBody);
    },
  };
}

/** The sandbox marks visits paid without money: only on a local stack or the dev project, and only when enabled. */
function sandboxAllowed(): boolean {
  const url = Deno.env.get('SUPABASE_URL') ?? '';
  return (
    Deno.env.get('PAYMENTS_SANDBOX_ENABLED') === 'true' &&
    /^(http:\/\/(localhost|127\.0\.0\.1|kong|host\.docker\.internal)(:\d+)?|https:\/\/okniddsbpzjflpdgtyax\.supabase\.co)\/?$/.test(
      url,
    )
  );
}

/**
 * The adapter for a provider code. Real providers (Notch Pay, CamPay…) are added here once the owner has chosen
 * one and saved its API documentation in docs/vendors/ (ADR-009).
 */
export function paymentAdapter(provider: string): PaymentAdapter | null {
  switch (provider) {
    case 'sandbox':
      return sandboxAllowed() ? sandboxAdapter() : null;
    default:
      return null;
  }
}
