import { describe, expect, it } from 'vitest';

import { platformOf } from './installPrompt';

describe('platformOf', () => {
  it('tells Android, iPhone, iPad and computers apart', () => {
    expect(platformOf('Mozilla/5.0 (Linux; Android 13; TECNO KG5)', 5)).toBe('android');
    expect(platformOf('Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)', 5)).toBe('ios');
    expect(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 5)).toBe('ios');
    expect(platformOf('Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)', 0)).toBe('other');
    expect(platformOf('Mozilla/5.0 (Windows NT 10.0; Win64; x64)', 10)).toBe('other');
  });
});
