import type { ContentItem } from '@jorapha/domain';
import { describe, expect, it } from 'vitest';

import {
  createEraseGuard,
  filesToDelete,
  mediaFileName,
  megabytes,
  staleIncoming,
} from './healthMedia';

const sha = 'a'.repeat(64);
const item = (over: Partial<ContentItem>): ContentItem => ({
  id: '00000000-0000-4000-8000-000000000001',
  code: 'hand-washing',
  kind: 'audio',
  version: 1,
  title: 'Hand washing',
  body: null,
  path: 'packs/fr/hand-washing-v1.mp3',
  mime_type: 'audio/mpeg',
  byte_size: 1_200_000,
  duration_seconds: 120,
  sha256: sha,
  approved_on: '2026-12-01',
  expires_at: '2027-06-01T00:00:00Z',
  ...over,
});

describe('health recordings on the phone', () => {
  it('names the file by item and approved checksum, for allowed recordings only', () => {
    expect(mediaFileName(item({}))).toBe(`00000000-0000-4000-8000-000000000001-${sha}.mp3`);
    expect(mediaFileName(item({ kind: 'video', path: 'v/clip.MP4' }))).toMatch(/\.mp4$/);
    expect(mediaFileName(item({ kind: 'text', path: null, body: 'x' }))).toBeNull();
    expect(mediaFileName(item({ path: 'x/evil.exe' }))).toBeNull();
    expect(mediaFileName(item({ kind: 'audio', path: 'x/clip.mp4' }))).toBeNull();
    expect(mediaFileName(item({ sha256: null }))).toBeNull();
    expect(mediaFileName(item({ id: '../../etc' }))).toBeNull();
  });

  it('another version is another file, so an old file is never played for it', () => {
    expect(mediaFileName(item({ sha256: 'b'.repeat(64) }))).not.toBe(mediaFileName(item({})));
  });

  it('deletes files of recordings no longer shown (expired, withdrawn, replaced)', () => {
    const kept = mediaFileName(item({}))!;
    expect(filesToDelete([kept, 'old.mp3', 'tmp-123'], [item({})])).toEqual(['old.mp3', 'tmp-123']);
    expect(filesToDelete([kept], [])).toEqual([kept]);
  });

  it('drops a download that was still running when the person signed out', () => {
    const guard = createEraseGuard();
    const before = guard.stamp();
    expect(guard.stillValid(before)).toBe(true);
    guard.erased();
    expect(guard.stillValid(before)).toBe(false);
    expect(guard.stillValid(guard.stamp())).toBe(true);
  });

  it('removes abandoned downloads, never one in progress, however old', () => {
    const running = 'a.mp3.1700000000000';
    const left = 'b.mp3.1766232000000';
    expect(staleIncoming([running, left, 'c.mp3'], new Set([running]))).toEqual([left, 'c.mp3']);
    expect(staleIncoming([running], new Set([running]))).toEqual([]);
    expect(staleIncoming([`${running}.tmp`, `${running}0`], new Set([running]))).toEqual([
      `${running}0`,
    ]);
  });

  it('shows the size before downloading', () => {
    expect(megabytes(1_200_000)).toBe('1.2');
    expect(megabytes(20_000)).toBe('0.1');
    expect(megabytes(null)).toBeNull();
    expect(megabytes(0)).toBeNull();
  });
});
