import { describe, expect, it } from 'vitest';

import { contentErrorKey, lowBitrate } from './rules';

describe('content rules', () => {
  it('maps database codes and hides unknown ones', () => {
    expect(contentErrorKey('OWN_CONTENT')).toBe('ownContent');
    expect(contentErrorKey('permission denied for table asset')).toBe('tryAgain');
  });

  it('accepts low-bitrate recordings only', () => {
    expect(lowBitrate('audio', 300_000, 60)).toBe(true); // 40 kbit/s
    expect(lowBitrate('audio', 900_000, 60)).toBe(false); // 120 kbit/s
    expect(lowBitrate('video', 3_500_000, 60)).toBe(true);
    expect(lowBitrate('video', 6_000_000, 60)).toBe(false);
  });
});
