import { describe, expect, it } from 'vitest';

import {
  attachmentPath,
  callErrorKey,
  callLinkShown,
  messageErrorKey,
  needsSendApproval,
  prefersAudioOnly,
  threadLinkShown,
  waitingMinutes,
} from './teleconsult';

const A = '00000000-0000-4000-8000-000000000001';
const M = '00000000-0000-4000-8000-000000000002';

describe('teleconsultation rules', () => {
  it('starts audio-only on weak or data-saving connections', () => {
    expect(prefersAudioOnly({ effectiveType: '2g' })).toBe(true);
    expect(prefersAudioOnly({ effectiveType: '3g' })).toBe(true);
    expect(prefersAudioOnly({ saveData: true, effectiveType: '4g' })).toBe(true);
    expect(prefersAudioOnly({ effectiveType: '4g', downlink: 0.5 })).toBe(true);
    expect(prefersAudioOnly({ effectiveType: '4g', downlink: 10 })).toBe(false);
    expect(prefersAudioOnly(undefined)).toBe(false);
  });

  it('asks before sending a large file on a slow, metered or data-saving connection (OFF-008)', () => {
    const big = 3 * 1024 * 1024;
    expect(needsSendApproval(big, { type: 'cellular' })).toBe(true);
    expect(needsSendApproval(big, { effectiveType: '2g' })).toBe(true);
    expect(needsSendApproval(big, { saveData: true })).toBe(true);
    expect(needsSendApproval(big, { type: 'wifi', effectiveType: '4g' })).toBe(false);
    expect(needsSendApproval(200_000, { type: 'cellular' })).toBe(false);
  });

  it('names attachments <appointment>/<message>.<ext>', () => {
    expect(attachmentPath(A, M, 'image/jpeg')).toBe(`${A}/${M}.jpg`);
    expect(attachmentPath(A, M, 'application/pdf')).toBe(`${A}/${M}.pdf`);
  });

  it('offers the room only around the appointment time', () => {
    const start = '2026-12-11T10:00:00Z';
    const end = '2026-12-11T10:30:00Z';
    expect(callLinkShown('video', 'confirmed', start, end, new Date('2026-12-11T09:50:00Z'))).toBe(
      true,
    );
    expect(callLinkShown('video', 'confirmed', start, end, new Date('2026-12-11T09:40:00Z'))).toBe(
      false,
    );
    expect(
      callLinkShown('audio', 'in_progress', start, end, new Date('2026-12-11T11:05:00Z')),
    ).toBe(false);
    expect(callLinkShown('chat', 'confirmed', start, end, new Date('2026-12-11T10:00:00Z'))).toBe(
      false,
    );
    expect(callLinkShown('video', 'requested', start, end, new Date('2026-12-11T10:00:00Z'))).toBe(
      false,
    );
  });

  it('offers messages for remote appointments, until 72 hours after the end', () => {
    const end = '2026-12-11T10:30:00Z';
    expect(threadLinkShown('chat', 'confirmed', end, new Date('2026-12-11T09:00:00Z'))).toBe(true);
    expect(threadLinkShown('video', 'completed', end, new Date('2026-12-13T10:00:00Z'))).toBe(true);
    expect(threadLinkShown('video', 'completed', end, new Date('2026-12-15T10:00:00Z'))).toBe(
      false,
    );
    expect(threadLinkShown('in_person', 'confirmed', end, new Date('2026-12-11T09:00:00Z'))).toBe(
      false,
    );
    expect(threadLinkShown('video', 'cancelled', end, new Date('2026-12-11T09:00:00Z'))).toBe(
      false,
    );
  });

  it('maps refusals to message keys', () => {
    expect(callErrorKey('NOT_NOW')).toBe('notNow');
    expect(callErrorKey('UNAUTHENTICATED')).toBe('notAllowed');
    expect(callErrorKey('NOT_CONFIGURED')).toBe('notConfigured');
    expect(callErrorKey(undefined)).toBe('tryAgain');
    expect(messageErrorKey({ message: 'UPLOADS_CLOSED' })).toBe('uploadsClosed');
    expect(messageErrorKey({ code: '42501', message: 'x' })).toBe('notAllowed');
    expect(messageErrorKey({ message: 'boom' })).toBe('tryAgain');
  });

  it('counts waiting minutes', () => {
    expect(waitingMinutes('2026-12-11T10:00:00Z', new Date('2026-12-11T10:07:30Z'))).toBe(7);
    expect(waitingMinutes('2026-12-11T10:00:00Z', new Date('2026-12-11T09:00:00Z'))).toBe(0);
  });
});
