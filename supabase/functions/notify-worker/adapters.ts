// Notification adapters (Step 5.3, TA §11). One interface per channel so a provider can be swapped without touching
// the worker. Never log the text, the phone number or the token: only channel, provider and result codes.

export interface SendResult {
  status: 'sent' | 'failed' | 'skipped';
  providerRef?: string;
  errorCode?: string;
}

export interface Adapter {
  channel: 'push' | 'sms' | 'email';
  provider: string;
  send(to: unknown, body: string, subject?: string | null): Promise<SendResult>;
}

/** Expo push (stays off until ADR-004 is approved; the channel switch decides, not this code). */
export const expoPush: Adapter = {
  channel: 'push',
  provider: 'expo',
  async send(to, body) {
    const tokens = Array.isArray(to) ? to.filter((t): t is string => typeof t === 'string') : [];
    if (tokens.length === 0) return { status: 'skipped', errorCode: 'NO_TOKEN' };
    const accessToken = Deno.env.get('EXPO_ACCESS_TOKEN');
    const response = await fetch('https://exp.host/--/api/v2/push/send', {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        ...(accessToken ? { authorization: `Bearer ${accessToken}` } : {}),
      },
      body: JSON.stringify(
        tokens.map((token) => ({ to: token, title: 'JoRapha', body, priority: 'default' })),
      ),
    }).catch(() => null);
    if (!response?.ok) return { status: 'failed', errorCode: `HTTP_${response?.status ?? 0}` };
    const json = (await response.json().catch(() => null)) as {
      data?: { id?: string; status?: string }[];
    } | null;
    // One ticket per token: sent if any device accepted it; the reference is the first accepted ticket.
    const tickets = json?.data ?? [];
    const accepted = tickets.find((t) => t.status === 'ok');
    if (!accepted) return { status: 'failed', errorCode: 'EXPO_ERROR' };
    return {
      status: 'sent',
      ...(accepted.id ? { providerRef: accepted.id } : {}),
      ...(tickets.some((t) => t.status !== 'ok') ? { errorCode: 'EXPO_PARTIAL' } : {}),
    };
  },
};

/**
 * Sandbox SMS/email: accepts the message and returns a reference, without contacting anyone. Used in tests and in
 * the dev project until a provider contract exists (ADR-009). A real provider is another Adapter with the same shape.
 */
function sandbox(channel: 'sms' | 'email'): Adapter {
  return {
    channel,
    provider: 'sandbox',
    send(to) {
      if (typeof to !== 'string' || to.length === 0)
        return Promise.resolve({ status: 'skipped', errorCode: 'NO_ADDRESS' });
      return Promise.resolve({ status: 'sent', providerRef: `sandbox-${crypto.randomUUID()}` });
    },
  };
}

export function adapterFor(channel: string, provider: string | null): Adapter | null {
  if (channel === 'push' && provider === 'expo') return expoPush;
  if ((channel === 'sms' || channel === 'email') && provider === 'sandbox') return sandbox(channel);
  return null; // no adapter for this provider yet: reported as skipped (NO_PROVIDER)
}

/**
 * USSD and IVR (pending telecom contracts): the interface only, with a mock. Behind the "ussd"/"ivr" channel switches,
 * which stay off. A session is a short menu exchange; no health data is ever read out or shown.
 */
export interface UssdSession {
  sessionId: string;
  msisdn: string;
  input: string;
}
export interface UssdReply {
  text: string;
  end: boolean;
}
export const mockUssd = (session: UssdSession, locale: 'fr' | 'en'): UssdReply => ({
  text:
    locale === 'fr'
      ? 'JoRapha : ouvrez l’application pour lire vos messages.'
      : 'JoRapha: open the app to read your messages.',
  end: true,
});
