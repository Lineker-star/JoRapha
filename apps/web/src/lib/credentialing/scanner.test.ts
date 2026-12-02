import { describe, expect, it, vi } from 'vitest';

import {
  definitionsAreRecent,
  instreamFrames,
  parseScanReply,
} from '../../../../../infra/scanner/protocol';
import {
  scanBytes,
  scannerConfig,
} from '../../../../../supabase/functions/credential-documents/scan';

const TOKEN = 't'.repeat(32);
const SHA = 'a'.repeat(64);
const config = { url: 'https://scanner.example/scan', token: TOKEN };
const bytes = new Uint8Array([1, 2, 3]);
const answering = (body: unknown, status = 200) =>
  vi.fn<typeof fetch>(() => Promise.resolve(Response.json(body, { status })));

describe('scanner settings (Edge Function)', () => {
  it('needs https and a long token', () => {
    expect(scannerConfig(config.url, TOKEN)).toEqual(config);
    expect(scannerConfig('http://scanner.example/scan', TOKEN)).toBeNull();
    expect(scannerConfig('https://user:pass@scanner.example/scan', TOKEN)).toBeNull();
    expect(scannerConfig(config.url, 'short')).toBeNull();
    expect(scannerConfig(undefined, TOKEN)).toBeNull();
    expect(scannerConfig('env(SCANNER_URL)', TOKEN)).toBeNull();
  });
});

describe('scanning (Edge Function)', () => {
  it('accepts a clear answer about exactly these bytes', async () => {
    const send = answering({ status: 'clean', sha256: SHA });
    expect(await scanBytes(bytes, SHA, config, send)).toBe('clean');
    expect(send.mock.calls[0]?.[1]).toMatchObject({ method: 'POST', redirect: 'error' });
    expect(
      await scanBytes(bytes, SHA, config, answering({ status: 'infected', sha256: SHA })),
    ).toBe('infected');
    expect(
      await scanBytes(bytes, SHA, config, answering({ status: 'unscannable', sha256: SHA })),
    ).toBe('unscannable');
  });

  it.each([
    ['an answer about other bytes', answering({ status: 'clean', sha256: 'b'.repeat(64) })],
    ['an answer without a hash', answering({ status: 'clean' })],
    ['an unknown status', answering({ status: 'probably fine', sha256: SHA })],
    ['an error status', answering({ status: 'clean', sha256: SHA }, 503)],
    ['an empty answer', answering(null)],
    ['a page instead of JSON', vi.fn<typeof fetch>(() => Promise.resolve(new Response('<html>')))],
    ['a network error', vi.fn<typeof fetch>(() => Promise.reject(new Error('down')))],
  ])('never treats %s as clean', async (_name, send) => {
    expect(await scanBytes(bytes, SHA, config, send)).toBe('failed');
  });
});

describe('clamd protocol (scanner service)', () => {
  it('sends the command, sized chunks and an end marker', () => {
    const frames = instreamFrames(new Uint8Array(5), 2);
    expect(new TextDecoder().decode(frames[0])).toBe('zINSTREAM\0');
    expect(frames.slice(1).map((f) => f.length)).toEqual([4, 2, 4, 2, 4, 1, 4]);
    expect([...(frames[1] ?? [])]).toEqual([0, 0, 0, 2]);
    expect([...(frames.at(-1) ?? [])]).toEqual([0, 0, 0, 0]);
  });

  it('reads only exact answers', () => {
    expect(parseScanReply('stream: OK\0')).toBe('clean');
    expect(parseScanReply('stream: Eicar-Test-Signature FOUND\0')).toBe('infected');
    for (const name of ['Limits.Exceeded.MaxFileSize', 'Encrypted.PDF']) {
      expect(parseScanReply(`stream: Heuristics.${name} FOUND\0`)).toBe('unscannable');
    }
    for (const reply of [
      '',
      'INSTREAM size limit exceeded. ERROR',
      'stream: OK FOUND maybe',
      'stream: Can not read ERROR',
      'other: OK',
    ]) {
      expect(parseScanReply(reply), reply).toBeNull();
    }
  });

  it('refuses old, missing or impossible virus definitions', () => {
    const now = Date.parse('2026-12-01T08:00:00Z');
    expect(definitionsAreRecent('ClamAV 1.4.3/27800/Mon Nov 30 08:00:00 2026\0', now)).toBe(true);
    expect(definitionsAreRecent('ClamAV 1.4.3/27000/Sun Nov 22 08:00:00 2026', now)).toBe(false);
    expect(definitionsAreRecent('ClamAV 1.4.3/27000/Tue Dec 29 08:00:00 2026', now)).toBe(false);
    expect(definitionsAreRecent('ClamAV 1.4.3', now)).toBe(false);
    expect(definitionsAreRecent('', now)).toBe(false);
  });
});
