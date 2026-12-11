// LiveKit access tokens (HS256 JWT) signed with WebCrypto. No SDK: the grant is small and fully under our control.
// Never grants recording, room administration or ingress; audio appointments may only publish the microphone.

export interface RoomGrant {
  room: string;
  identity: string;
  channel: 'video' | 'audio';
  /** Seconds since the epoch. */
  expiresAt: number;
}

function base64url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const encoder = new TextEncoder();

export function claimsFor(grant: RoomGrant, apiKey: string, now: number): Record<string, unknown> {
  return {
    iss: apiKey,
    sub: grant.identity,
    nbf: now - 10,
    exp: grant.expiresAt,
    jti: crypto.randomUUID(),
    video: {
      room: grant.room,
      roomJoin: true,
      canPublish: true,
      canSubscribe: true,
      // Messages go through the database (append-only, audited), never through LiveKit data channels.
      canPublishData: false,
      canUpdateOwnMetadata: false,
      roomRecord: false,
      roomAdmin: false,
      roomCreate: false,
      roomList: false,
      ingressAdmin: false,
      canPublishSources: grant.channel === 'audio' ? ['microphone'] : ['microphone', 'camera'],
    },
  };
}

export async function signToken(
  grant: RoomGrant,
  apiKey: string,
  apiSecret: string,
  now: number,
): Promise<string> {
  const header = base64url(encoder.encode(JSON.stringify({ alg: 'HS256', typ: 'JWT' })));
  const payload = base64url(encoder.encode(JSON.stringify(claimsFor(grant, apiKey, now))));
  const key = await crypto.subtle.importKey(
    'raw',
    encoder.encode(apiSecret),
    { name: 'HMAC', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = new Uint8Array(
    await crypto.subtle.sign('HMAC', key, encoder.encode(`${header}.${payload}`)),
  );
  return `${header}.${payload}.${base64url(signature)}`;
}
